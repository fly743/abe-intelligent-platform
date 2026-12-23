package com.abe.web.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Stream;

/**
 * 读取 DeepSeek Harness 当前 profile 的插件启用清单。
 *
 * 这里只读取 profile 目录下的 package.json 与 patch 文件，不读取账号、API Key、
 * 凭据或会话数据。Harness 的 profile bundles / patch 是插件启用范围的权威来源；
 * Java 服务与端口是否可达属于“依赖服务健康状态”，不能用它冒充 Harness 插件状态。
 */
@Service
public class HarnessPluginService {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Value("${abe.harness.profile-dir:}")
    private String configuredProfileDir;

    @Value("${abe.harness.profile-name:web}")
    private String profileName;

    public Map<String, Object> status() {
        Path profileDir = resolveProfileDir();
        List<Path> patchFiles = new ArrayList<>();
        boolean dirAvailable = profileDir != null && Files.isDirectory(profileDir);
        JsonNode packageJson = null;
        String packageText = "";
        String readError = null;

        if (dirAvailable) {
            Path packageFile = profileDir.resolve("package.json");
            if (Files.isRegularFile(packageFile)) {
                try {
                    packageText = Files.readString(packageFile, StandardCharsets.UTF_8);
                    packageJson = MAPPER.readTree(packageText);
                } catch (Exception error) {
                    readError = "无法解析 Harness profile package.json：" + error.getMessage();
                }
            } else {
                readError = "Harness profile 目录存在，但没有 package.json";
            }
            try (Stream<Path> stream = Files.list(profileDir)) {
                stream.filter(Files::isRegularFile)
                        .filter(path -> {
                            String name = path.getFileName().toString().toLowerCase(Locale.ROOT);
                            return name.endsWith(".yml") || name.endsWith(".yaml");
                        })
                        .forEach(patchFiles::add);
            } catch (IOException error) {
                if (readError == null) {
                    readError = "无法读取 Harness profile patch 文件：" + error.getMessage();
                }
            }
        } else {
            readError = "未找到 Harness profile 目录：" + (profileDir == null ? "未配置" : profileDir.toString());
        }

        List<String> patchTexts = new ArrayList<>();
        for (Path file : patchFiles) {
            try {
                patchTexts.add(Files.readString(file, StandardCharsets.UTF_8));
            } catch (IOException ignored) {
                // 单个 patch 文件不可读时继续使用其余证据，并在结果中保留来源说明。
            }
        }

        List<Map<String, Object>> plugins = new ArrayList<>();
        plugins.add(buildPlugin("QA", "abe-qa", "harness-plugin-abe-qa", "ABE 知识问答插件", "abe_qa",
                "harnessQA", "qa", "知识问答入口与 abe_qa 工具",
                packageJson, packageText, patchTexts, dirAvailable, readError));
        plugins.add(buildPlugin("CODEGEN", "abe-codegen", "harness-plugin-abe-codegen", "ABE 代码生成与验证插件", "abe_codegen_verify",
                "harnessCodegen", "codegen", "策略解析、代码生成与沙箱验证入口",
                packageJson, packageText, patchTexts, dirAvailable, readError));
        plugins.add(buildPlugin("WORKBENCH", "abe-workbench", "harness-plugin-abe-workbench", "ABE Web 展示插件", "abe_workbench",
                "harnessWorkbench", "workbench", "工作台链接与前端展示入口",
                packageJson, packageText, patchTexts, dirAvailable, readError));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("available", dirAvailable && readError == null);
        result.put("source", "harness-profile");
        result.put("profileName", profileName);
        result.put("profileDir", profileDir == null ? null : profileDir.toString());
        result.put("readAt", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
        result.put("patchFiles", patchFiles.stream().map(path -> path.getFileName().toString()).toList());
        result.put("note", dirAvailable
                ? "插件状态来自 Harness profile 的 bundles / patch 启用清单；它只表示插件是否装载和启用，不表示 A/B/8090 依赖服务是否可达。"
                : "未读取到 Harness profile，无法确认三个自研插件的装载/启用状态；此结果不等于插件离线，也不使用 Java 服务健康状态替代。");
        result.put("error", readError);
        result.put("plugins", plugins);
        return result;
    }

    private Map<String, Object> buildPlugin(String key,
                                            String pluginId,
                                            String packageName,
                                            String displayName,
                                            String toolName,
                                            String feature,
                                            String legacyFeature,
                                            String featureLabel,
                                            JsonNode packageJson,
                                            String packageText,
                                            List<String> patchTexts,
                                            boolean dirAvailable,
                                            String readError) {
        String[] aliases = new String[]{pluginId, packageName, key.toLowerCase(Locale.ROOT)};
        Boolean bundleListed = bundleListed(packageJson, aliases);
        boolean packageReferenced = isPackageReferenced(packageJson, packageText, aliases);
        boolean bundled = bundleListed != null ? bundleListed : packageReferenced;
        boolean patchMentioned = false;
        Boolean patchDisabled = null;
        String patchEvidence = null;
        for (String patchText : patchTexts) {
            if (containsAlias(patchText, aliases)) {
                patchMentioned = true;
            }
            Boolean decision = patchDisabledState(patchText, aliases);
            if (decision != null) {
                patchDisabled = decision;
                patchEvidence = decision ? "patch disabled: true" : "patch disabled: false";
            }
        }

        String state;
        String label;
        boolean loaded;
        boolean enabled;
        String evidence;
        if (!dirAvailable) {
            state = "unknown";
            label = "未知";
            loaded = false;
            enabled = false;
            evidence = "profile-unavailable";
        } else if (patchDisabled != null) {
            state = patchDisabled ? "disabled" : "enabled";
            label = patchDisabled ? "已禁用" : "已启用";
            loaded = !patchDisabled;
            enabled = !patchDisabled;
            evidence = patchEvidence;
        } else if (bundleListed != null && !bundleListed) {
            // Harness 插件页关闭插件时会把它从 profile 的 dsh.profile.bundles 移除，
            // 但本地链接安装的依赖仍留在 package.json.dependencies 里；不能把依赖存在当成启用。
            if (packageReferenced) {
                state = "disabled";
                label = "已禁用";
                loaded = false;
                enabled = false;
                evidence = "profile bundles 已移除（依赖仍安装）";
            } else {
                state = "not_loaded";
                label = "未装载";
                loaded = false;
                enabled = false;
                evidence = readError == null ? "profile 未列出该 bundle" : readError;
            }
        } else if (bundled || patchMentioned) {
            state = "enabled";
            label = "已启用";
            loaded = true;
            enabled = true;
            evidence = patchMentioned ? "profile patch insert" : "profile bundles";
        } else {
            state = "not_loaded";
            label = "未装载";
            loaded = false;
            enabled = false;
            evidence = readError == null ? "profile 未列出该 bundle" : readError;
        }

        Map<String, Object> plugin = new LinkedHashMap<>();
        plugin.put("key", key);
        plugin.put("pluginId", pluginId);
        plugin.put("packageName", packageName);
        plugin.put("name", displayName);
        plugin.put("toolName", toolName);
        plugin.put("feature", feature);
        plugin.put("legacyFeature", legacyFeature);
        plugin.put("featureLabel", featureLabel);
        plugin.put("state", state);
        plugin.put("displayState", state);
        plugin.put("status", state);
        plugin.put("statusLabel", label);
        plugin.put("loaded", loaded);
        plugin.put("enabled", enabled);
        plugin.put("reachable", enabled);
        plugin.put("stateSource", "harness-profile");
        plugin.put("evidence", evidence);
        plugin.put("description", "Harness 自研插件；启用状态决定对应工具和前端入口是否可用。Java 依赖服务健康状态单独展示。");
        return plugin;
    }

    /**
     * 读取 package.json 的 dsh.profile.bundles（Harness 当前启用插件清单的权威来源）。
     * 返回 null 表示该字段不存在（旧格式回退），返回 false 表示明确不在启用清单中。
     */
    private Boolean bundleListed(JsonNode packageJson, String[] aliases) {
        if (packageJson == null) {
            return null;
        }
        JsonNode bundles = packageJson.path("dsh").path("profile").path("bundles");
        if (!bundles.isArray()) {
            return null;
        }
        for (JsonNode item : bundles) {
            if (containsAlias(item.asText(""), aliases)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 判断插件包是否仍作为依赖或链接存在。依赖仍在不代表启用，只用于区分
     * “用户关闭但从 bundles 移除”和“从未装载”。
     */
    private boolean isPackageReferenced(JsonNode packageJson, String packageText, String[] aliases) {
        if (packageJson != null) {
            JsonNode dependencies = packageJson.path("dependencies");
            if (dependencies.isObject()) {
                var fields = dependencies.fields();
                while (fields.hasNext()) {
                    if (containsAlias(fields.next().getKey(), aliases)) {
                        return true;
                    }
                }
            }
        }
        return containsAlias(packageText, aliases);
    }

    /**
     * 在 patch 文本中按 YAML 列表条目查找目标插件的 disabled 状态。
     * 只检查该条目自己的块，避免把相邻插件的 disabled 误算到当前插件。
     */
    private Boolean patchDisabledState(String text, String[] aliases) {
        if (text == null || text.isBlank()) {
            return null;
        }
        String[] lines = text.split("\\r?\\n");
        Boolean decision = null;
        for (int index = 0; index < lines.length; index++) {
            if (!containsAlias(lines[index], aliases)) {
                continue;
            }
            int blockStart = findBlockStart(lines, index);
            int blockIndent = indentOf(lines[blockStart]);
            int blockEnd = lines.length - 1;
            for (int cursor = blockStart + 1; cursor < lines.length; cursor++) {
                String trimmed = lines[cursor].trim();
                if (trimmed.isEmpty()) {
                    continue;
                }
                int indent = indentOf(lines[cursor]);
                if (trimmed.startsWith("- ") && indent <= blockIndent) {
                    blockEnd = cursor - 1;
                    break;
                }
                if (!trimmed.startsWith("- ") && indent <= blockIndent) {
                    blockEnd = cursor - 1;
                    break;
                }
            }
            for (int cursor = blockStart; cursor <= blockEnd; cursor++) {
                String line = lines[cursor].trim();
                if (line.startsWith("disabled:")) {
                    String value = line.substring(line.indexOf(':') + 1).trim().toLowerCase(Locale.ROOT);
                    if ("true".equals(value) || "false".equals(value)) {
                        decision = "true".equals(value);
                    }
                } else if (line.startsWith("enabled:")) {
                    String value = line.substring(line.indexOf(':') + 1).trim().toLowerCase(Locale.ROOT);
                    if ("true".equals(value) || "false".equals(value)) {
                        decision = !"true".equals(value);
                    }
                }
            }
        }
        return decision;
    }

    private int findBlockStart(String[] lines, int aliasIndex) {
        int aliasIndent = indentOf(lines[aliasIndex]);
        String aliasTrimmed = lines[aliasIndex].trim();
        if (aliasTrimmed.startsWith("- ")) {
            return aliasIndex;
        }
        for (int cursor = aliasIndex - 1; cursor >= 0; cursor--) {
            String trimmed = lines[cursor].trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            int indent = indentOf(lines[cursor]);
            if (trimmed.startsWith("- ") && indent <= aliasIndent) {
                return cursor;
            }
            if (indent < aliasIndent && !trimmed.startsWith("- ")) {
                // 继续向上找父级列表项（例如 - insert: 下的 - id:）。
                aliasIndent = indent;
            }
        }
        return Math.max(0, aliasIndex - 1);
    }

    private int indentOf(String line) {
        int indent = 0;
        while (indent < line.length()) {
            char ch = line.charAt(indent);
            if (ch == ' ') {
                indent++;
            } else if (ch == '\t') {
                indent += 2;
            } else {
                break;
            }
        }
        return indent;
    }

    private boolean containsAlias(String text, String[] aliases) {
        if (text == null || text.isBlank()) {
            return false;
        }
        String lower = text.toLowerCase(Locale.ROOT);
        for (String alias : aliases) {
            if (alias != null && !alias.isBlank() && lower.contains(alias.toLowerCase(Locale.ROOT))) {
                return true;
            }
        }
        return false;
    }

    private Path resolveProfileDir() {
        String configured = configuredProfileDir == null ? "" : configuredProfileDir.trim();
        if (!configured.isEmpty()) {
            return Paths.get(configured);
        }
        String env = System.getenv("ABE_HARNESS_PROFILE_DIR");
        if (env != null && !env.isBlank()) {
            return Paths.get(env.trim());
        }
        String dshHome = System.getenv("DSH_HOME");
        if (dshHome != null && !dshHome.isBlank()) {
            return Paths.get(dshHome.trim(), "profiles", profileName);
        }
        String userHome = System.getProperty("user.home", "");
        if (userHome.isBlank()) {
            return null;
        }
        return Paths.get(userHome, ".dsh", "profiles", profileName);
    }
}
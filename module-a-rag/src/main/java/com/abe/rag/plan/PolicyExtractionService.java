package com.abe.rag.plan;

import com.abe.rag.config.ChatKeyValidator;
import com.abe.rag.config.RagProperties;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

/**
 * 需求解析：自然语言 → {policy, attributes, plaintext}。
 *
 * <p>这一步原本由 Harness 里的模型隐式完成，前端直连服务后没有人做，因此显式化为独立接口。
 * 本类先检查策略语法，再由 CA 任务接口执行最终校验。
 * 只解析访问条件和演示明文；attributes 固定为空，真实用户属性由 CA 从数据库查询。
 */
@Service
public class PolicyExtractionService {

    private static final Logger log = LoggerFactory.getLogger(PolicyExtractionService.class);

    private static final Set<String> OPERATORS = Set.of("AND", "OR");

    private static final Pattern IDENTIFIER = Pattern.compile("[A-Za-z0-9][A-Za-z0-9_-]{0,63}");

    private static final String SYSTEM_PROMPT = """
            你是 CP-ABE 演示需求的解析器。把用户的中文需求转换成访问策略和非敏感演示明文。用户授权属性只能由 CA 查询。

            只输出一个 JSON 对象，不要输出解释、不要用 Markdown 代码块包裹：
            {
              "policy": "dept_emergency AND role_doctor",
              "attributes": [],
              "plaintext": "demo",
              "needsClarification": false,
              "questions": [],
              "explanation": "用 1~2 句中文说明策略含义及它与代码生成任务的衔接"
            }

            规则：
            1. 属性标识符只能包含字母、数字、下划线、连字符，1-64 位，首字符不能是连字符，不能是 AND 或 OR；
            2. 策略只支持正向属性、AND、OR 和括号，AND 优先级高于 OR，总长度不超过 4096 字符；
            3. attributes 固定输出空数组；不推测当前用户身份，不承诺解密成功。
               登录后的真实属性由 CA 从数据库读取，不能由模型或自然语言声明授予；
            4. 常见中文映射：急诊科=dept_emergency，心内科=dept_cardio，儿科=dept_pediatrics，
               医生=role_doctor，护士=role_nurse，管理员=role_admin，医院A=hospital_a，医院B=hospital_b；
               其他概念请自行转成语义清晰的英文小写标识符；
            5. plaintext 使用简短、无敏感信息的演示文本，未说明时用 "demo"；
            6. 如果需求无法确定策略或属性（例如只说"帮我加密"），把 needsClarification 设为 true，
               policy 设为空字符串，questions 中给出 1-3 个具体追问问题；
            7. explanation 必须同时说清两点：①策略本身的含义（需要同时/任一具备哪些属性才能解密）；
               ②与代码生成任务的衔接：该策略会作为 B 模块 CA 待确认任务的访问策略，执行时由 CA 从数据库
               查询当前账号已授予的属性（不采用自然语言中声明的属性），演示明文用无敏感信息的文本。
               不得声称当前账号已获授权、任务已创建或一定能执行，也不要提及旧接口 /internal/codegen/verify。
            """;

    private static final String RETRY_SUFFIX = """
            \n\n注意：上一次输出无法解析。本次必须只输出 JSON 对象本身，不要任何前后缀文字。
            """;

    private static final String ENCRYPTION_PROMPT = SYSTEM_PROMPT + """

            本次是独立加密并公开发布任务，以下规则覆盖前面的演示文本默认规则：
            1. JSON 额外返回 name 字段，表示用户指定的公开名称。“描述是今日天气”也可表示名称。
            2. plaintext 必须逐字提取用户明确提供的原始文本，保留标点和空白，不改写、翻译、概括。
               不强制用户加引号。比如“帮我加密这段文本：今天是个好日子，只有A医院医生能看，描述是今日天气，
               并发布到共享密文区”应提取 plaintext="今天是个好日子"、name="今日天气"、
               policy="hospital_a AND role_doctor"。不要把访问条件、名称或发布指令并入 plaintext。
            3. name 和 plaintext 必须直接来自用户原文；未提供、无法确定边界或有歧义时返回 null。
               缺少文本时绝不能填 demo，缺少名称时也不能自行取名。
            4. 需求可能包含多轮“补充说明”。结合上下文保留已提供的信息；明确修改时以最新补充为准。
               后续单独提供的引号文本可以补充前文缺失的 plaintext，不要求再次重复完整指令。
            5. policy 只表示谁可以解密，不表示当前用户已获授权。访问条件不明确或逻辑有歧义时返回 null。
               A医院、医院A 都映射 hospital_a，医生映射 role_doctor，同时满足用 AND。
            6. 只追问无法确定的字段，不要求用户重新提供已经明确给出的信息。
            """;

    private final ChatClient chatClient;
    private final RagProperties properties;
    private final ObjectMapper mapper = new ObjectMapper();

    public PolicyExtractionService(ChatClient chatClient, RagProperties properties) {
        this.chatClient = chatClient;
        this.properties = properties;
    }

    public PolicyPlan extract(String requirement) {
        long start = System.currentTimeMillis();
        if (!StringUtils.hasText(requirement)) {
            throw new IllegalArgumentException("requirement 不能为空");
        }
        ChatKeyValidator.check(properties.getChat().getApiKey());

        ModelOutput output = callModel(requirement, false);
        if (output == null) {
            output = callModel(requirement, true);
        }
        if (output == null) {
            throw new IllegalStateException("需求解析失败：模型未返回可解析的 JSON");
        }

        long elapsed = System.currentTimeMillis() - start;
        String plaintext = StringUtils.hasText(output.plaintext()) ? output.plaintext() : "demo";
        String explanation = StringUtils.hasText(output.explanation()) ? output.explanation().trim() : "";

        if (output.needsClarification() || !StringUtils.hasText(output.policy())) {
            List<String> questions = output.questions() == null || output.questions().isEmpty()
                    ? List.of("请说明访问策略（哪些属性组合可以解密）以及测试用户的属性。")
                    : output.questions().stream().filter(StringUtils::hasText).map(String::trim).toList();
            log.info("需求解析需要追问：{}，耗时 {} ms", questions, elapsed);
            return new PolicyPlan(requirement, null, List.of(), plaintext, true, questions, explanation, elapsed);
        }

        String policy = output.policy().trim();
        String syntaxError = validatePolicy(policy);
        if (syntaxError != null) {
            log.warn("模型输出的策略不合法：{}（{}）", policy, syntaxError);
            return new PolicyPlan(requirement, null, List.of(), plaintext, true,
                    List.of("无法从需求中确定合法的访问策略（" + syntaxError + "），请明确属性与逻辑关系。"),
                    explanation, elapsed);
        }

        // 模型仅解释访问策略，授权属性由 CA 查询，不能使用模型推测的身份。
        log.info("需求解析成功：policy=[{}]，耗时 {} ms", policy, elapsed);
        return new PolicyPlan(requirement, policy, List.of(), plaintext, false,
                List.of(), explanation, elapsed);
    }

    /** 加密发布专用解析：模型先理解自然表达，再检查缺项和原文一致性。 */
    public EncryptionPlan extractEncryption(String requirement) {
        long start = System.currentTimeMillis();
        if (!StringUtils.hasText(requirement)) throw new IllegalArgumentException("requirement 不能为空");
        ChatKeyValidator.check(properties.getChat().getApiKey());
        ModelOutput output = callModel(requirement, false, ENCRYPTION_PROMPT);
        if (output == null) output = callModel(requirement, true, ENCRYPTION_PROMPT);
        if (output == null) throw new IllegalStateException("加密需求解析失败，请稍后重试，已有输入无需重新填写");

        // 不采用模型编造/改写的名称和文本，更不能以默认 demo 替代用户输入。
        String name = StringUtils.hasText(output.name()) && requirement.contains(output.name().trim())
                ? output.name().trim() : null;
        String plaintext = StringUtils.hasText(output.plaintext()) && requirement.contains(output.plaintext())
                ? output.plaintext() : null;
        String policy = StringUtils.hasText(output.policy()) ? output.policy().trim() : null;
        if (policy != null && validatePolicy(policy) != null) policy = null;
        List<String> questions = new ArrayList<>();
        if (plaintext == null) questions.add("请补充需要加密的原始文本；如果文本与操作说明不容易区分，可以用引号标出文本范围。");
        if (name == null) questions.add("这条共享资料叫什么名字？请给一个可以公开展示的名称。");
        if (policy == null) questions.add("哪些人可以解密？请说明需要同时满足哪些条件，或满足其中任意条件即可。");
        return new EncryptionPlan(requirement, name, plaintext, policy, List.of(), !questions.isEmpty(),
                questions, "", System.currentTimeMillis() - start);
    }

    public record EncryptionPlan(String requirement, String name, String plaintext, String policy,
                                 List<String> attributes, boolean needsClarification, List<String> questions,
                                 String explanation, long latencyMs) { }

    private ModelOutput callModel(String requirement, boolean retry) {
        return callModel(requirement, retry, SYSTEM_PROMPT);
    }

    private ModelOutput callModel(String requirement, boolean retry, String systemPrompt) {
        String user = (retry ? requirement + RETRY_SUFFIX : requirement);
        String raw;
        try {
            raw = chatClient.prompt()
                    .system(systemPrompt)
                    .user(user)
                    .call()
                    .content();
        } catch (RuntimeException e) {
            throw new IllegalStateException("调用对话模型失败：" + e.getMessage(), e);
        }
        if (!StringUtils.hasText(raw)) {
            return null;
        }
        String json = extractJsonObject(raw);
        if (json == null) {
            log.warn("模型输出不含可解析 JSON，长度={}", raw.length());
            return null;
        }
        try {
            return mapper.readValue(json, ModelOutput.class);
        } catch (Exception e) {
            log.warn("模型 JSON 解析失败，类型={}", e.getClass().getSimpleName());
            return null;
        }
    }

    /** 模型偶尔会用 ```json 包裹或加前后缀，取第一个 { 到最后一个 } 之间的内容。 */
    private String extractJsonObject(String raw) {
        int start = raw.indexOf('{');
        int end = raw.lastIndexOf('}');
        if (start < 0 || end <= start) {
            return null;
        }
        return raw.substring(start, end + 1);
    }

    /** 从策略表达式里抽取全部属性标识符（排除 AND/OR），保持出现顺序并去重。 */
    private List<String> parseAttributes(String policy) {
        Set<String> attributes = new LinkedHashSet<>();
        Matcher matcher = IDENTIFIER.matcher(policy);
        while (matcher.find()) {
            String token = matcher.group();
            if (!OPERATORS.contains(token.toUpperCase(Locale.ROOT))) {
                attributes.add(token);
            }
        }
        return new ArrayList<>(attributes);
    }

    /** 返回 null 表示合法，否则返回人可读的错误原因。 */
    private String validatePolicy(String policy) {
        if (policy.length() > 4096) {
            return "策略超过 4096 字符";
        }
        int depth = 0;
        int maxDepth = 0;
        for (char c : policy.toCharArray()) {
            if (Character.isLetterOrDigit(c) || c == '_' || c == '-' || c == ' ') {
                continue;
            }
            if (c == '(') {
                depth++;
                maxDepth = Math.max(maxDepth, depth);
            } else if (c == ')') {
                depth--;
                if (depth < 0) {
                    return "括号不匹配";
                }
            } else {
                return "含不支持的字符：" + c;
            }
        }
        if (depth != 0) {
            return "括号不匹配";
        }
        if (maxDepth > 32) {
            return "括号嵌套超过 32 层";
        }
        List<String> attributes = parseAttributes(policy);
        if (attributes.isEmpty()) {
            return "策略中没有有效属性";
        }
        if (attributes.size() > 64) {
            return "策略中属性超过 64 个";
        }
        // 去除运算符后，相邻引号之外不应出现连续标识符（用空格分隔即可接受）
        return null;
    }

    /** 模型输出结构；容忍多余字段。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record ModelOutput(String policy, List<String> attributes, String plaintext, String name,
                       boolean needsClarification, List<String> questions, String explanation) {
    }
}

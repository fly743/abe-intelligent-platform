package com.abe.codegen.ca;

import com.abe.codegen.ca.entity.UserRole;
import java.io.Console;
import java.util.Arrays;
import java.util.Properties;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import org.springframework.boot.*;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.*;
import org.springframework.stereotype.Component;

/** 只在部署者显式启用的非 Web 命令中运行，不提供初始化 HTTP 接口。 */
@Component
@Profile({"ca-admin-init", "ca-key-init"})
public class CaInitializationCommand implements ApplicationRunner {
    private final UserService users;
    private final CaKeyService keys;
    private final Environment environment;
    public CaInitializationCommand(UserService users, CaKeyService keys, Environment environment) {
        this.users = users; this.keys = keys; this.environment = environment;
    }
    /** 根据显式选择的命令模式创建管理员或初始化 CA 密钥，交互读取并确认口令。 */
    @Override public void run(ApplicationArguments args) throws Exception {
        if (!"none".equalsIgnoreCase(environment.getProperty("spring.main.web-application-type"))) {
            throw new IllegalStateException("初始化必须以 --spring.main.web-application-type=none 执行");
        }
        boolean admin = environment.acceptsProfiles(Profiles.of("ca-admin-init"));
        boolean key = environment.acceptsProfiles(Profiles.of("ca-key-init"));
        if (admin == key) throw new IllegalArgumentException("每次只能选择一种初始化模式");
        // 显式指定本地凭据文件时，复用同一初始化逻辑，便于部署脚本执行。
        // 命令行只传文件路径，不传密码；此分支仍仅在非 Web 初始化命令中可用。
        String credentialFile = environment.getProperty("abe.ca.bootstrap-file");
        if (credentialFile != null) {
            Properties credentials = new Properties();
            try (var reader = Files.newBufferedReader(Path.of(credentialFile), StandardCharsets.UTF_8)) {
                credentials.load(reader);
            }
            String secret = credentials.getProperty(admin ? "ADMIN_PASSWORD" : "ABE_CA_KEY_PASSWORD");
            if (secret == null || secret.isBlank()) throw new IllegalArgumentException("本地凭据文件缺少所需配置");
            char[] password = secret.toCharArray();
            try {
                if (admin) users.register(credentials.getProperty("ADMIN_USERNAME"), secret, UserRole.ADMIN);
                else keys.initialize(password);
                System.out.println("Initialization completed.");
            } finally { Arrays.fill(password, '\0'); credentials.clear(); }
            return;
        }
        Console console = System.console();
        if (console == null) throw new IllegalStateException("请在本机交互终端执行，或显式指定本地初始化凭据文件");
        String username = admin ? console.readLine("Admin username: ") : null;
        char[] first = console.readPassword(admin ? "Admin password: " : "CA key password (12+ characters): ");
        char[] second = console.readPassword("Confirm password: ");
        try {
            if (first == null || second == null || !Arrays.equals(first, second)) throw new IllegalArgumentException("两次口令不一致");
            if (admin) users.register(username, new String(first), UserRole.ADMIN);
            else keys.initialize(first);
            console.printf("Initialization completed.%n");
        } finally {
            if (first != null) Arrays.fill(first, '\0');
            if (second != null) Arrays.fill(second, '\0');
        }
    }
}

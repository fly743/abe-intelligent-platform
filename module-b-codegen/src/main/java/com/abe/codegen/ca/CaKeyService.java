package com.abe.codegen.ca;

import com.abe.codegen.crypto.*;
import java.nio.file.*;
import java.util.Arrays;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

/** 业务主密钥只在后端使用；恢复失败绝不重新 Setup。 */
@Service
public class CaKeyService {
    private final Environment environment;
    private BswCryptoService crypto;
    public CaKeyService(Environment environment) { this.environment = environment; }
    public Path directory() { return Path.of(environment.getProperty("ABE_CA_KEY_DIR", "secrets/ca")).toAbsolutePath().normalize(); }
    /** 首次业务请求时解锁已有 CA 主密钥，此后复用同一个密码服务实例。
     * 文件或口令错误时拒绝服务，不重新生成系统参数，以免旧密钥和密文失效。 */
    public synchronized BswCryptoService crypto() {
        if (crypto != null) return crypto;
        Path dir = directory();
        if (!Files.isRegularFile(dir.resolve("initialized"))) throw new IllegalStateException("CA 未初始化");
        String secret = environment.getProperty("ABE_CA_KEY_PASSWORD");
        if (secret == null || secret.length() < 12) throw new IllegalStateException("缺少 CA 解锁配置");
        char[] password = secret.toCharArray();
        try {
            crypto = BswCryptoService.restoreProtected(Files.readAllBytes(dir.resolve("public.bin")),
                    BswProtectedKeyFiles.read(dir.resolve("master.protected")), password);
            return crypto;
        } catch (Exception e) { throw new IllegalStateException("CA 密钥恢复失败"); }
        finally { Arrays.fill(password, '\0'); }
    }
    /** 首次部署时执行 Setup，保存公钥和口令保护的主密钥，最后写入完成标记。
     * 已存在的目录一律不覆盖，初始化中断后由部署者检查处理。 */
    public void initialize(char[] password) throws Exception {
        if (password == null || password.length < 12) throw new IllegalArgumentException("CA 保护口令至少 12 个字符");
        Path dir = directory();
        if (Files.exists(dir)) throw new IllegalStateException("密钥目录已存在，请检查；不会覆盖或自动重新初始化");
        Files.createDirectories(dir.getParent());
        Files.createDirectory(dir);
        var service = new BswCryptoService();
        Files.write(dir.resolve("public.bin"), service.exportPublicKey(), StandardOpenOption.CREATE_NEW);
        byte[] protectedKey = service.exportProtectedMasterKey(password);
        try { BswProtectedKeyFiles.saveNew(dir.resolve("master.protected"), protectedKey); }
        finally { Arrays.fill(protectedKey, (byte) 0); }
        Files.writeString(dir.resolve("initialized"), "CA v1", StandardOpenOption.CREATE_NEW);
    }
}

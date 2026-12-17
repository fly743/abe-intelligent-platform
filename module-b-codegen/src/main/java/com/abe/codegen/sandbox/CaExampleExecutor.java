package com.abe.codegen.sandbox;

import com.abe.codegen.crypto.BswCryptoService;
import com.abe.codegen.model.CodegenResult;
import com.abe.codegen.policy.PolicyParser;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/** 生成并运行可信示例：仅接收已由 CA 签发的用户私钥，不在沙箱中 Setup 或 KeyGen。 */
@Service
public class CaExampleExecutor {
    private final DockerExampleExecutor executor;
    public CaExampleExecutor(@Value("${abe.codegen.module-directory:module-b-codegen}") String directory) {
        executor = new DockerExampleExecutor(Path.of(directory));
    }
    public record Result(String source, SandboxResult sandbox) { }

    /** 通过有界标准输入交付公钥、用户私钥和明文，源码及容器参数不含密钥。 */
    public Result execute(String policy, BswCryptoService crypto, BswCryptoService.UserKey key, byte[] plaintext)
            throws InterruptedException {
        new PolicyParser().parse(policy);
        String source = TEMPLATE.replace("__POLICY__", Base64.getEncoder().encodeToString(policy.getBytes(StandardCharsets.UTF_8)));
        byte[] publicKey = crypto.exportPublicKey();
        byte[] userKey = crypto.exportUserKey(key);
        byte[] payload = null;
        try {
            payload = ByteBuffer.allocate(12 + publicKey.length + userKey.length + plaintext.length)
                    .putInt(publicKey.length).put(publicKey).putInt(userKey.length).put(userKey)
                    .putInt(plaintext.length).put(plaintext).array();
            var generated = new CodegenResult(CodegenResult.Status.SUCCESS, CodegenResult.Stage.GENERATION,
                    List.of(new CodegenResult.GeneratedFile("AbeExample.java", source)), "可信源码已生成");
            return new Result(source, executor.executeGenerated(generated, payload));
        } finally {
            Arrays.fill(userKey, (byte) 0);
            if (payload != null) Arrays.fill(payload, (byte) 0);
        }
    }
    private static final String TEMPLATE = """
            import com.abe.codegen.crypto.BswCryptoService;
            import com.abe.codegen.policy.PolicyParser;
            import java.io.DataInputStream;
            import java.nio.charset.StandardCharsets;
            import java.util.Arrays;
            import java.util.Base64;

            /** 使用 CA 公钥与当前用户获签私钥完成加解密，不生成主密钥或自行声明属性。 */
            public final class AbeExample {
                /** 从后端管道读取长度受限的数据块，不从命令行或源码获取密钥。 */
                private static byte[] read(DataInputStream input, int maximum) throws Exception {
                    int size = input.readInt();
                    if (size < 0 || size > maximum) throw new IllegalArgumentException("输入长度非法");
                    byte[] value = input.readNBytes(size);
                    if (value.length != size) throw new IllegalArgumentException("输入不完整");
                    return value;
                }
                public static void main(String[] args) throws Exception {
                    var input = new DataInputStream(System.in);
                    byte[] pub = read(input, 256 * 1024 + 256);
                    byte[] key = read(input, 256 * 1024 + 256);
                    byte[] plaintext = null;
                    int status = 0;
                    try {
                        plaintext = read(input, 4096);
                        // 只恢复公开参数；本实例不持有主密钥，无法自行签发其他属性私钥。
                        var service = BswCryptoService.restore(pub, null);
                        var userKey = service.importUserKey(key);
                        String policy = new String(Base64.getDecoder().decode("__POLICY__"), StandardCharsets.UTF_8);
                        var encrypted = service.encrypt(new PolicyParser().parse(policy), plaintext);
                        try {
                            byte[] recovered = service.decrypt(userKey, encrypted);
                            try {
                                if (!Arrays.equals(plaintext, recovered)) throw new IllegalStateException("回读不一致");
                                System.out.println("DECRYPTION_SUCCESS");
                            } finally { Arrays.fill(recovered, (byte) 0); }
                        } catch (BswCryptoService.PolicyNotSatisfiedException e) {
                            System.err.println("POLICY_NOT_SATISFIED"); status = 3;
                        }
                    } finally {
                        Arrays.fill(key, (byte) 0);
                        if (plaintext != null) Arrays.fill(plaintext, (byte) 0);
                    }
                    if (status != 0) System.exit(status);
                }
            }
            """;
}

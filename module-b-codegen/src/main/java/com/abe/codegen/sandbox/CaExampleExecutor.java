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

/** 生成并运行可信加密、解密及完整示例；不在沙箱中 Setup 或 KeyGen。 */
@Service
public class CaExampleExecutor {
    private final DockerExampleExecutor executor;
    public CaExampleExecutor(@Value("${abe.codegen.module-directory:module-b-codegen}") String directory) {
        executor = new DockerExampleExecutor(Path.of(directory));
    }
    public record Result(String source, SandboxResult sandbox) { }

    public String encryptionSource(String policy) {
        new PolicyParser().parse(policy);
        return ENCRYPT_TEMPLATE.replace("__POLICY__", Base64.getEncoder().encodeToString(policy.getBytes(StandardCharsets.UTF_8)));
    }

    public String decryptionSource() { return DECRYPT_TEMPLATE; }

    /** 加密只交付公开参数和明文，不签发或传入用户私钥。 */
    public Result executeEncryption(String policy, BswCryptoService crypto, byte[] plaintext) {
        String source = encryptionSource(policy);
        if (plaintext == null || plaintext.length == 0 || plaintext.length > 4096) {
            return notRun(source, SandboxResult.Outcome.INVALID_INPUT, "加密示例需要 1 至 4096 字节的演示文本");
        }
        byte[] payload = null;
        try {
            payload = payload(crypto.exportPublicKey(), plaintext);
            return executeIndependent(source, payload, DockerExampleExecutor.Operation.ENCRYPT);
        } catch (RuntimeException e) {
            return notRun(source, SandboxResult.Outcome.EXECUTION_FAILED, "未能准备加密代码的运行输入，请检查 CA 配置；已发布的密文不受影响");
        } finally { if (payload != null) Arrays.fill(payload, (byte) 0); }
    }

    /** 密文参数必须来自持久化记录；不接收明文，不在示例中重新加密。 */
    public Result executeDecryption(BswCryptoService crypto, BswCryptoService.UserKey key, byte[] ciphertext) {
        String source = decryptionSource();
        if (ciphertext == null || ciphertext.length == 0 || ciphertext.length > 256 * 1024 + 4096 + 256) {
            return notRun(source, SandboxResult.Outcome.INVALID_INPUT, "密文包为空或超过文本演示的沙箱输入上限，未运行解密代码");
        }
        byte[] userKey = null;
        byte[] payload = null;
        try {
            userKey = crypto.exportUserKey(key);
            payload = payload(crypto.exportPublicKey(), userKey, ciphertext);
            return executeIndependent(source, payload, DockerExampleExecutor.Operation.DECRYPT);
        } catch (RuntimeException e) {
            return notRun(source, SandboxResult.Outcome.EXECUTION_FAILED, "未能准备解密代码的运行输入，请检查 CA 配置；后端解密结果仍保留");
        } finally {
            if (userKey != null) Arrays.fill(userKey, (byte) 0);
            if (payload != null) Arrays.fill(payload, (byte) 0);
        }
    }

    private Result executeIndependent(String source, byte[] payload, DockerExampleExecutor.Operation operation) {
        var generated = new CodegenResult(CodegenResult.Status.SUCCESS, CodegenResult.Stage.GENERATION,
                List.of(new CodegenResult.GeneratedFile("AbeExample.java", source)), "可信源码已生成");
        try {
            return new Result(source, executor.executeGenerated(generated, payload, operation));
        } catch (DockerExampleExecutor.ExecutionInterrupted e) {
            Thread.currentThread().interrupt();
            return new Result(source, e.result());
        } catch (InterruptedException e) {
            // 容器阶段的中断都由上面的结构化异常报告，此处发生于 Docker 前置检查。
            Thread.currentThread().interrupt();
            return notRun(source, SandboxResult.Outcome.EXECUTION_FAILED, "Docker 前置检查被中断，未创建容器；可保留本次业务结果");
        } catch (RuntimeException e) {
            return new Result(source, new SandboxResult(SandboxResult.StageStatus.NOT_RUN, SandboxResult.StageStatus.NOT_RUN,
                    SandboxResult.Outcome.CLEANUP_FAILED, SandboxResult.CleanupStatus.FAILED,
                    "沙箱异常中止，容器清理状态未确认，请维护者检查 Docker；本次业务结果仍保留"));
        }
    }

    private static Result notRun(String source, SandboxResult.Outcome outcome, String message) {
        return new Result(source, new SandboxResult(SandboxResult.StageStatus.NOT_RUN, SandboxResult.StageStatus.NOT_RUN,
                outcome, SandboxResult.CleanupStatus.NOT_NEEDED, message));
    }

    private static byte[] payload(byte[]... fields) {
        long size = 4L * fields.length;
        for (byte[] field : fields) size += field.length;
        if (size > 1024 * 1024) throw new IllegalArgumentException("运行输入超过 1 MiB");
        var buffer = ByteBuffer.allocate((int) size);
        for (byte[] field : fields) buffer.putInt(field.length).put(field);
        return buffer.array();
    }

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
    private static final String ENCRYPT_TEMPLATE = """
            import com.abe.codegen.crypto.BswCryptoService;
            import com.abe.codegen.policy.PolicyParser;
            import java.io.DataInputStream;
            import java.nio.charset.StandardCharsets;
            import java.util.Arrays;
            import java.util.Base64;

            /** 只使用公开参数独立加密；运行时读入明文，源码不含明文或任何私钥。 */
            public final class AbeExample {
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
                    byte[] plaintext = null;
                    byte[] ciphertext = null;
                    try {
                        plaintext = read(input, 4096);
                        if (plaintext.length == 0) throw new IllegalArgumentException("演示文本不能为空");
                        var service = BswCryptoService.restore(pub, null);
                        String policy = new String(Base64.getDecoder().decode("__POLICY__"), StandardCharsets.UTF_8);
                        var encrypted = service.encrypt(new PolicyParser().parse(policy), plaintext);
                        ciphertext = service.exportCiphertext(encrypted);
                        // 检查生成的完整密文包可读取；沙箱样本不替换后端已经发布的业务密文。
                        service.importCiphertext(ciphertext);
                        System.out.println("ENCRYPTION_SUCCESS");
                    } finally {
                        if (plaintext != null) Arrays.fill(plaintext, (byte) 0);
                        if (ciphertext != null) Arrays.fill(ciphertext, (byte) 0);
                    }
                }
            }
            """;

    private static final String DECRYPT_TEMPLATE = """
            import com.abe.codegen.crypto.BswCryptoService;
            import java.io.DataInputStream;
            import java.util.Arrays;

            /** 使用当前用户获签私钥，独立解密共享区保存的同一份密文，不重新加密。 */
            public final class AbeExample {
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
                    byte[] ciphertext = null;
                    byte[] recovered = null;
                    int status = 0;
                    try {
                        ciphertext = read(input, 256 * 1024 + 4096 + 256);
                        var service = BswCryptoService.restore(pub, null);
                        var userKey = service.importUserKey(key);
                        var encrypted = service.importCiphertext(ciphertext);
                        try {
                            recovered = service.decrypt(userKey, encrypted);
                            // 只输出状态，恢复文本不进入容器 stdout、stderr 或日志。
                            System.out.println("DECRYPTION_SUCCESS");
                        } catch (BswCryptoService.PolicyNotSatisfiedException e) {
                            System.err.println("POLICY_NOT_SATISFIED"); status = 3;
                        }
                    } finally {
                        Arrays.fill(key, (byte) 0);
                        if (ciphertext != null) Arrays.fill(ciphertext, (byte) 0);
                        if (recovered != null) Arrays.fill(recovered, (byte) 0);
                    }
                    if (status != 0) System.exit(status);
                }
            }
            """;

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

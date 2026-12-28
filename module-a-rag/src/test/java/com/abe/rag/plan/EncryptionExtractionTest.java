package com.abe.rag.plan;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

import com.abe.rag.config.RagProperties;
import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClient;

/** 使用模拟模型响应验证发布边界，不访问付费模型、向量库或 CA。 */
class EncryptionExtractionTest {
    private PolicyExtractionService service(String... responses) {
        ChatClient model = mock(ChatClient.class, RETURNS_DEEP_STUBS);
        when(model.prompt().system(anyString()).user(anyString()).call().content())
                .thenReturn(responses[0], java.util.Arrays.copyOfRange(responses, 1, responses.length));
        RagProperties properties = new RagProperties();
        properties.getChat().setApiKey("local-test-only");
        return new PolicyExtractionService(model, properties);
    }

    @Test
    void acceptsLiteralTextWithoutQuotesAndDescriptionAsName() {
        String request = "帮我加密这段文本：今天是个好日子，只有A医院医生能看，描述是今日天气，并发布到共享密文区";
        var plan = service("""
                {"name":"今日天气","plaintext":"今天是个好日子","policy":"hospital_a AND role_doctor"}
                """).extractEncryption(request);
        assertFalse(plan.needsClarification());
        assertEquals("今天是个好日子", plan.plaintext());
        assertEquals("今日天气", plan.name());
        assertEquals("hospital_a AND role_doctor", plan.policy());
        assertTrue(plan.attributes().isEmpty());
    }

    @Test
    void onlyAsksForMissingNameAndKeepsExistingTextAndPolicy() {
        var plan = service("""
                {"name":null,"plaintext":"今天是个好日子","policy":"hospital_a AND role_doctor"}
                """).extractEncryption("加密文本今天是个好日子，只允许A医院医生查看，并发布到共享区");
        assertTrue(plan.needsClarification());
        assertEquals(1, plan.questions().size());
        assertTrue(plan.questions().get(0).contains("名称"));
        assertEquals("今天是个好日子", plan.plaintext());
    }

    @Test
    void neverSubstitutesInventedDemoOrInventedName() {
        var plan = service("""
                {"name":"自动报告","plaintext":"demo","policy":"role_doctor"}
                """).extractEncryption("帮我加密并发布到共享区，只允许医生查看");
        assertNull(plan.name());
        assertNull(plan.plaintext());
        assertEquals(2, plan.questions().size());
    }

    @Test
    void rejectsRewrittenPlaintextAndUnsupportedPolicy() {
        var plan = service("""
                {"name":"天气","plaintext":"今天真好","policy":"NOT role_doctor!"}
                """).extractEncryption("加密文本“今天是个好日子”，名称天气，非医生不能看，发布到共享区");
        assertNull(plan.plaintext());
        assertNull(plan.policy());
        assertEquals("天气", plan.name());
        assertEquals(2, plan.questions().size());
    }

    @Test
    void combinesSupplementAndPreservesExactPunctuationAndWhitespace() {
        var plan = service("""
                {"name":"新天气","plaintext":" 今天，真好！ ","policy":"role_doctor"}
                """).extractEncryption("加密文本“ 今天，真好！ ”，名称旧天气，只允许医生查看并发布\n补充说明：名称改成新天气");
        assertFalse(plan.needsClarification());
        assertEquals(" 今天，真好！ ", plan.plaintext());
        assertEquals("新天气", plan.name());
    }

    @Test
    void retriesMalformedJsonButDoesNotExposeModelContent() {
        var plan = service("bad json", """
                {"name":"天气","plaintext":"晴天","policy":"role_doctor"}
                """).extractEncryption("把晴天加密，名称天气，发布给医生");
        assertFalse(plan.needsClarification());
        assertThrows(IllegalStateException.class, () -> service("not json").extractEncryption("帮我加密"));
    }

    @Test
    void legacyPolicyExtractionRetainsItsOriginalDemoDefault() {
        PolicyPlan plan = service("""
                {"policy":"role_doctor","attributes":[],"needsClarification":false}
                """).extract("生成医生属性策略的完整加解密验证代码");
        assertEquals("demo", plan.plaintext());
        assertEquals("role_doctor", plan.policy());
        assertFalse(plan.needsClarification());
    }
}

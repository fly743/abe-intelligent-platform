package com.abe.rag.config;

/**
 * 对话模型 key 的前置校验。
 *
 * <p>把“占位符没替换”“从文档里连中文一起复制”这类问题，变成服务端可读的错误提示，
 * 而不是等到 JDK HttpClient 抛出 {@code invalid header value} 才发现。
 */
public final class ChatKeyValidator {

    private ChatKeyValidator() {
    }

    public static void check(String apiKey) {
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalStateException("未配置对话模型 key：请设置环境变量 ABE_RAG_CHAT_API_KEY");
        }
        if (!apiKey.equals(apiKey.trim())) {
            throw new IllegalStateException("对话模型 key 首尾含空白字符，请检查环境变量赋值");
        }
        for (int i = 0; i < apiKey.length(); i++) {
            char c = apiKey.charAt(i);
            if (c < 0x21 || c > 0x7E) {
                throw new IllegalStateException(
                        "对话模型 key 含空白或非 ASCII 字符（可能是占位符 sk-... 未替换），"
                                + "请设置为真实的 API key");
            }
        }
    }
}

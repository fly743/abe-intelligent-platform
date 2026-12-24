package com.abe.rag.qa;

import com.abe.rag.config.ChatKeyValidator;
import com.abe.rag.config.RagProperties;
import com.abe.rag.retrieve.RagRetrievalService;
import com.abe.rag.retrieve.RetrievedSnippet;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

/**
 * RAG 问答：检索 → 拼上下文 → 调模型 → 引用校验。
 *
 * <p>三条硬约束：只能依据编号片段作答；证据不足拒答；答案中的 [n] 必须能反查真实片段。
 */
@Service
public class RagQaService {

    private static final Logger log = LoggerFactory.getLogger(RagQaService.class);

    private static final String SYSTEM_PROMPT = """
            你是属性基加密（ABE）领域的严谨技术助手。回答必须遵守：
            1. 只能依据用户消息中「参考片段」的内容作答，不得使用片段之外的知识；
            2. 每个事实性陈述后面用 [编号] 标注来源，编号必须来自给定的片段；
            3. 严格围绕用户当前问题作答，只回答被问到的内容：
               - 问定义/是什么：给出定义与核心特征即可；
               - 问对比/区别：只做被问对象之间的对比；
               - 不要主动扩展用户没有问到的内容（如 CP-ABE/KP-ABE 分类、完整四步流程、属性撤销、典型场景、常见误区等），
                 除非用户问题明确问到，或是回答所问内容所必需；
               - 先给 1~2 句结论，再用不超过 4 条要点展开说明或对比，总长度尽量控制在 300 字以内；
            4. 若片段不足以回答问题，直接输出"根据现有资料无法确定"，并简短说明缺少哪类资料；不要补充推测、旧流程或未提及的细节；
               片段已足够回答时，不要在末尾罗列"无法确定的部分"或"片段未涉及"；
            5. 使用简体中文，不要大段复述片段原文；
            6. 工程实现索引类片段只描述本项目编写文档时的实现原理、参数与限制，不代表当前部署、接口启用或运行状态；
               不得据此判断接口是否可用、Docker 是否可用、当前账号是否已有授权、某个任务能否执行，运行结果以任务/接口实际返回为准；
            7. 若用户请求是执行类操作（如生成、编译、运行、验证代码或对某策略加解密），只回答其中涉及的 ABE 原理或策略语法，
               并明确执行结果以代码生成任务返回为准，不要判断能否执行，也不要反问部署状态。
            """;

    private static final String REFUSAL = "根据现有资料无法确定。";

    /** 拒答检测不看标点：模型常写成“无法确定——”而不是句号。 */
    private static final String REFUSAL_MARKER = "根据现有资料无法确定";

    private static final Pattern REF_PATTERN = Pattern.compile("\\[(\\d{1,2})]");

    private final RagRetrievalService retrievalService;
    private final ChatClient chatClient;
    private final RagProperties properties;

    public RagQaService(RagRetrievalService retrievalService, ChatClient chatClient,
                        RagProperties properties) {
        this.retrievalService = retrievalService;
        this.chatClient = chatClient;
        this.properties = properties;
    }

    public AskResult ask(String question, Integer topK) {
        long start = System.currentTimeMillis();
        if (!StringUtils.hasText(question)) {
            throw new IllegalArgumentException("question 不能为空");
        }

        List<RetrievedSnippet> snippets = retrievalService.retrieve(question, topK, null);
        if (snippets.isEmpty()) {
            return new AskResult(question, REFUSAL, true,
                    "检索无相关片段（低于阈值 " + properties.getRetrieve().getScoreThreshold() + "）",
                    List.of(), 0, List.of(), System.currentTimeMillis() - start);
        }
        ChatKeyValidator.check(properties.getChat().getApiKey());

        String context = retrievalService.buildContext(snippets);
        String answer = chatClient.prompt()
                .system(SYSTEM_PROMPT)
                .user("参考片段：\n" + context + "\n\n用户问题：" + question)
                .call()
                .content();
        if (answer == null || answer.isBlank()) {
            answer = REFUSAL;
        }

        Set<Integer> usedRefs = new LinkedHashSet<>();
        List<Integer> invalidRefs = new ArrayList<>();
        Matcher matcher = REF_PATTERN.matcher(answer);
        while (matcher.find()) {
            int ref = Integer.parseInt(matcher.group(1));
            if (ref >= 1 && ref <= snippets.size()) {
                usedRefs.add(ref);
            } else {
                invalidRefs.add(ref);
            }
        }
        List<RetrievedSnippet> citations = snippets.stream()
                .filter(s -> usedRefs.contains(s.ref()))
                .toList();

        boolean refused = answer.contains(REFUSAL_MARKER);
        if (!invalidRefs.isEmpty()) {
            log.warn("无效引用编号 {}，question={}", invalidRefs, question);
        }
        log.info("问答：召回 {} 条，引用 {} 条，拒答={}，耗时 {} ms",
                snippets.size(), citations.size(), refused, System.currentTimeMillis() - start);

        return new AskResult(question, answer.trim(), refused, null, citations,
                snippets.size(), invalidRefs, System.currentTimeMillis() - start);
    }
}

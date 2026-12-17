package com.abe.codegen.ca;

import com.abe.codegen.ca.entity.AttributeRequest;
import com.abe.codegen.ca.entity.AttributeRequest.Status;
import com.abe.codegen.ca.entity.UserRole;
import com.abe.codegen.ca.repository.AttributeRequestRepository;
import com.abe.codegen.ca.repository.UserRepository;
import com.abe.codegen.policy.AttributeRules;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AttributeRequestService {
    public record View(Long id, String username, List<String> attributes, List<String> grantedAttributes, String reason, Status status,
                       Instant createdAt, Instant reviewedAt, String reviewNote) { }

    private final AttributeRequestRepository requests;
    private final UserRepository users;
    private final UserService authorization;

    public AttributeRequestService(AttributeRequestRepository requests, UserRepository users, UserService authorization) {
        this.requests = requests;
        this.users = users;
        this.authorization = authorization;
    }

    /** 根据登录身份提交申请。同一用户等待审批期间保留一条待处理申请。 */
    @Transactional
    public View submit(String username, List<String> attributes, String reason) {
        List<String> names = requestedNames(attributes);
        String explanation = requiredText(reason, "请填写申请理由（最多 500 字符）");
        var user = authorization.current(username);
        users.findForUpdate(user.getId()).orElseThrow();
        if (requests.existsByUserIdAndStatus(user.getId(), Status.PENDING)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "已有待审批申请，请等待管理员处理");
        }
        return view(requests.save(new AttributeRequest(user.getId(), names, explanation)), username);
    }

    /** 普通用户只读取自己的申请和审批结果。 */
    @Transactional(readOnly = true)
    public List<View> mine(String username) {
        var user = authorization.current(username);
        return requests.findTop50ByUserIdOrderByIdDesc(user.getId()).stream()
                .map(request -> view(request, username)).toList();
    }

    /** 管理员按提交顺序查看待审批申请。 */
    @Transactional(readOnly = true)
    public List<View> pending() {
        return requests.findTop50ByStatusOrderByIdAsc(Status.PENDING).stream()
                .map(request -> view(request, applicantName(request))).toList();
    }

    /** 锁定申请，由管理员决定；批准和写入实际属性在同一事务内完成。 */
    @Transactional
    public View review(String admin, Long id, Status decision, String note, List<String> attributes) {
        var reviewer = authorization.current(admin);
        if (reviewer.getRole() != UserRole.ADMIN) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        if (decision != Status.APPROVED && decision != Status.REJECTED) {
            throw new IllegalArgumentException("请选择批准或拒绝");
        }
        String explanation = note == null ? "" : note.strip();
        if (decision == Status.REJECTED || !explanation.isEmpty()) {
            explanation = requiredText(explanation, "请填写审批意见（最多 500 字符，拒绝时必填）");
        }
        var request = requests.findForUpdate(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "属性申请不存在"));
        if (request.getStatus() != Status.PENDING) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "该申请已处理，请刷新列表");
        }
        List<String> granted = List.of();
        if (decision == Status.APPROVED) {
            granted = AttributeRules.validateAttributes(attributes);
            authorization.grant(admin, request.getUserId(), granted);
        }
        request.review(decision, reviewer.getId(), explanation, granted);
        return view(request, applicantName(request));
    }

    private String applicantName(AttributeRequest request) {
        return users.findById(request.getUserId()).orElseThrow().getUsername();
    }

    private static String requiredText(String value, String message) {
        String text = value == null ? "" : value.strip();
        if (text.isEmpty() || text.length() > 500) throw new IllegalArgumentException(message);
        return text;
    }

    /** 申请可描述中文业务身份，下发时才使用正式 ABE 属性命名规则。 */
    private static List<String> requestedNames(List<String> attributes) {
        if (attributes == null || attributes.isEmpty() || attributes.size() > AttributeRules.MAX_ATTRIBUTES) {
            throw new IllegalArgumentException("请填写 1 至 64 个申请属性");
        }
        var names = new java.util.LinkedHashSet<String>();
        for (String raw : attributes) {
            String name = raw == null ? "" : raw.strip();
            if (name.isEmpty() || name.length() > AttributeRules.MAX_NAME_LENGTH
                    || name.contains(",") || name.contains("，") || name.codePoints().anyMatch(Character::isISOControl)) {
                throw new IllegalArgumentException("每个申请属性须为 1 至 64 个字符，请用逗号分隔多个属性");
            }
            names.add(name);
        }
        return List.copyOf(names);
    }

    private static View view(AttributeRequest request, String username) {
        return new View(request.getId(), username, request.attributes(), request.grantedAttributes(), request.getReason(), request.getStatus(),
                request.getCreatedAt(), request.getReviewedAt(), request.getReviewNote());
    }
}

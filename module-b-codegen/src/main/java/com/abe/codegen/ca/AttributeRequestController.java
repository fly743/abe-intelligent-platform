package com.abe.codegen.ca;

import com.abe.codegen.ca.entity.AttributeRequest.Status;
import java.security.Principal;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/ca")
public class AttributeRequestController {
    private final AttributeRequestService service;

    public AttributeRequestController(AttributeRequestService service) {
        this.service = service;
    }

    public record Application(List<String> attributes, String reason) { }
    public record Decision(Status decision, String note, List<String> attributes) { }

    @GetMapping("/attribute-requests/me")
    public List<AttributeRequestService.View> mine(Principal principal) {
        return service.mine(principal.getName());
    }

    @PostMapping("/attribute-requests")
    public AttributeRequestService.View submit(Principal principal, @RequestBody Application body) {
        return service.submit(principal.getName(), body.attributes(), body.reason());
    }

    @GetMapping("/admin/attribute-requests")
    public List<AttributeRequestService.View> pending() {
        return service.pending();
    }

    @PostMapping("/admin/attribute-requests/{id}/decision")
    public AttributeRequestService.View decide(Principal principal, @PathVariable Long id, @RequestBody Decision body) {
        return service.review(principal.getName(), id, body.decision(), body.note(), body.attributes());
    }
}

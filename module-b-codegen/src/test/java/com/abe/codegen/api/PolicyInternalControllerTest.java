package com.abe.codegen.api;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class PolicyInternalControllerTest {
    private final org.springframework.test.web.servlet.MockMvc mvc = MockMvcBuilders
            .standaloneSetup(new PolicyInternalController()).build();

    @Test void validPolicyReturnsTreeAndParseTime() throws Exception {
        mvc.perform(post("/internal/policy/parse").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"policy\":\"(student AND xidian) OR role_admin\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success", is(true)))
                .andExpect(jsonPath("$.rootType", is("Or")))
                .andExpect(jsonPath("$.durationMs", greaterThanOrEqualTo(1)));
    }

    @Test void invalidPolicyReturnsBadRequest() throws Exception {
        mvc.perform(post("/internal/policy/parse").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"policy\":\"student AND\"}"))
                .andExpect(status().isBadRequest());
    }
}

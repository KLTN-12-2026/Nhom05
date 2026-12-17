package com.example.demochatbot.dto;

import lombok.Data;

@Data
public class SocialLoginRequest {
    private String token;
    private String idToken;
    private String authenticationToken;
    private String nonce;
}

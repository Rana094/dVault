package com.dvault.sharing;
import jakarta.validation.constraints.*;
public record RedemptionInput(@Size(max=64) String token, @Size(max=20) String code, @Size(max=72) String password) {
    @com.fasterxml.jackson.annotation.JsonIgnore
    @AssertTrue(message="Provide exactly one token or code")
    public boolean isCredentialSelectionValid() { return (token!=null && !token.isBlank()) != (code!=null && !code.isBlank()); }
    @Override public String toString() { return "RedemptionInput[redacted]"; }
}

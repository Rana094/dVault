package com.dvault.monitoring;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

public class MetricsScrapeFilter extends OncePerRequestFilter {
    private static final String BEARER_PREFIX = "Bearer ";
    private final byte[] expectedToken;

    public MetricsScrapeFilter(String scrapeToken) {
        byte[] bytes = scrapeToken == null ? new byte[0] : scrapeToken.getBytes(StandardCharsets.UTF_8);
        this.expectedToken = bytes.length >= 16 ? bytes : null;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (expectedToken != null
                && "GET".equalsIgnoreCase(request.getMethod())
                && "/actuator/prometheus".equals(request.getRequestURI())
                && SecurityContextHolder.getContext().getAuthentication() == null) {
            String header = request.getHeader("Authorization");
            if (header != null && header.startsWith(BEARER_PREFIX)) {
                byte[] provided = header.substring(BEARER_PREFIX.length()).getBytes(StandardCharsets.UTF_8);
                if (MessageDigest.isEqual(expectedToken, provided)) {
                    var auth = new UsernamePasswordAuthenticationToken(
                        "prometheus-scraper",
                        null,
                        List.of(new SimpleGrantedAuthority("ROLE_METRICS_SCRAPER"))
                    );
                    var context = SecurityContextHolder.createEmptyContext();
                    context.setAuthentication(auth);
                    SecurityContextHolder.setContext(context);
                }
            }
        }
        chain.doFilter(request, response);
    }
}

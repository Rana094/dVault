package com.dvault.storage;

import java.net.URI;
import java.nio.file.Path;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3ClientBuilder;
import software.amazon.awssdk.services.s3.S3Configuration;

@Configuration
@EnableConfigurationProperties(StorageProperties.class)
public class StorageConfiguration {

    @Bean
    StorageProvider storageProvider(StorageProperties properties) {
        if (properties.getMaxFileSizeBytes() <= 0) {
            throw new IllegalStateException("dvault.storage.max-file-size-bytes must be positive");
        }
        String mode = properties.getMode() == null ? "local" : properties.getMode().trim().toLowerCase();
        return switch (mode) {
            case "local" -> new LocalStorageProvider(
                    Path.of(properties.getLocal().getRootDir()), properties.getMaxFileSizeBytes());
            case "s3" -> createS3Provider(properties);
            default -> throw new IllegalStateException("Unsupported dvault.storage.mode: " + properties.getMode());
        };
    }

    private static S3StorageProvider createS3Provider(StorageProperties properties) {
        StorageProperties.S3 s3 = properties.getS3();
        String bucket = requireNonBlank(s3.getBucket(), "dvault.storage.s3.bucket");
        String region = requireNonBlank(s3.getRegion(), "dvault.storage.s3.region");
        String accessKey = requireNonBlank(s3.getAccessKey(), "dvault.storage.s3.access-key");
        String secretKey = requireNonBlank(s3.getSecretKey(), "dvault.storage.s3.secret-key");

        S3ClientBuilder builder = S3Client.builder()
                .region(Region.of(region))
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(accessKey, secretKey)))
                .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(s3.isPathStyleAccess()).build());
        if (s3.getEndpoint() != null && !s3.getEndpoint().isBlank()) {
            builder.endpointOverride(URI.create(s3.getEndpoint().trim()));
        }
        return new S3StorageProvider(builder.build(), bucket, properties.getMaxFileSizeBytes());
    }

    private static String requireNonBlank(String value, String propertyName) {
        if (value == null || value.isBlank()) {
            throw new IllegalStateException("Missing required storage configuration: " + propertyName);
        }
        return value.trim();
    }
}

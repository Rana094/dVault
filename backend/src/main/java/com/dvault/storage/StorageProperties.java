package com.dvault.storage;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "dvault.storage")
public class StorageProperties {
    public static final long DEFAULT_MAX_FILE_SIZE_BYTES = 25L * 1024 * 1024;
    public static final long DEFAULT_USER_QUOTA_BYTES = 250L * 1024 * 1024;

    private String mode = "local";
    private long maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE_BYTES;
    private long userQuotaBytes = DEFAULT_USER_QUOTA_BYTES;
    private Local local = new Local();
    private S3 s3 = new S3();

    public String getMode() { return mode; }
    public void setMode(String mode) { this.mode = mode; }
    public long getMaxFileSizeBytes() { return maxFileSizeBytes; }
    public void setMaxFileSizeBytes(long maxFileSizeBytes) { this.maxFileSizeBytes = maxFileSizeBytes; }
    public long getUserQuotaBytes() { return userQuotaBytes; }
    public void setUserQuotaBytes(long userQuotaBytes) { this.userQuotaBytes = userQuotaBytes; }
    public Local getLocal() { return local; }
    public void setLocal(Local local) { this.local = local; }
    public S3 getS3() { return s3; }
    public void setS3(S3 s3) { this.s3 = s3; }

    public static class Local {
        private String rootDir = "./storage/vault";
        public String getRootDir() { return rootDir; }
        public void setRootDir(String rootDir) { this.rootDir = rootDir; }
    }

    public static class S3 {
        private String endpoint = "";
        private String region = "us-east-1";
        private String bucket = "";
        private String accessKey = "";
        private String secretKey = "";
        private boolean pathStyleAccess = false;

        public String getEndpoint() { return endpoint; }
        public void setEndpoint(String endpoint) { this.endpoint = endpoint; }
        public String getRegion() { return region; }
        public void setRegion(String region) { this.region = region; }
        public String getBucket() { return bucket; }
        public void setBucket(String bucket) { this.bucket = bucket; }
        public String getAccessKey() { return accessKey; }
        public void setAccessKey(String accessKey) { this.accessKey = accessKey; }
        public String getSecretKey() { return secretKey; }
        public void setSecretKey(String secretKey) { this.secretKey = secretKey; }
        public boolean isPathStyleAccess() { return pathStyleAccess; }
        public void setPathStyleAccess(boolean pathStyleAccess) { this.pathStyleAccess = pathStyleAccess; }
    }
}

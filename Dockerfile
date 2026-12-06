FROM node:24-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM eclipse-temurin:21-jdk-alpine AS backend-build
WORKDIR /app
COPY backend/mvnw backend/pom.xml ./backend/
COPY backend/.mvn ./backend/.mvn
RUN chmod +x backend/mvnw && cd backend && ./mvnw -B dependency:go-offline
COPY backend/src ./backend/src
COPY --from=frontend-build /app/frontend/dist ./frontend/dist
RUN cd backend && ./mvnw -B package -DskipTests

FROM eclipse-temurin:21-jre-alpine
RUN addgroup -S dvault && adduser -S dvault -G dvault \
    && mkdir -p /var/lib/dvault/storage \
    && chown -R dvault:dvault /var/lib/dvault
WORKDIR /app
COPY --from=backend-build /app/backend/target/dvault-0.1.0-SNAPSHOT.jar app.jar
USER dvault
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
    CMD wget -qO- http://localhost:8080/api/health || exit 1
ENTRYPOINT ["java", "-jar", "/app/app.jar"]

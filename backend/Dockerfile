# syntax=docker/dockerfile:1.7
FROM eclipse-temurin:17.0.21.1_2-jdk-jammy@sha256:8fa8154a51eb54bcc7d2579576ed1003beeb81e1efd6b9b2e2bee92d3e42ece3 AS build
WORKDIR /workspace/backend

COPY backend/gradlew backend/settings.gradle backend/build.gradle ./
COPY backend/gradle ./gradle
RUN chmod +x gradlew && ./gradlew dependencies --no-daemon --console=plain

COPY LICENSE THIRD_PARTY_NOTICES.md /workspace/
COPY backend/src ./src
RUN ./gradlew bootJar --no-daemon --console=plain \
    && java -Djarmode=tools -jar build/libs/*.jar extract --layers --destination /workspace/layers \
    && mv /workspace/layers/application/*.jar /workspace/layers/application/sluice.jar

# Throwaway stage: fetch and verify the Application Insights agent, and syntax-check the entrypoint.
# Maven Central occasionally serves a wrong body with HTTP 200 on CI runners, so every attempt is
# checksum-verified and retried (with backoff), across both Maven Central hostnames.
FROM eclipse-temurin:17.0.21.1_2-jdk-jammy@sha256:8fa8154a51eb54bcc7d2579576ed1003beeb81e1efd6b9b2e2bee92d3e42ece3 AS agent
ARG AGENT_VERSION=3.7.10
ARG AGENT_SHA256=93a70c8f5d364c7e777f6c4d1b235dba91aef8448bd3fa94359f1d7f3e2eb0ec
WORKDIR /download
RUN set -eu; \
    command -v curl >/dev/null || { apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*; }; \
    file="applicationinsights-agent-${AGENT_VERSION}.jar"; \
    path="maven2/com/microsoft/azure/applicationinsights-agent/${AGENT_VERSION}/${file}"; \
    for attempt in 1 2 3 4 5; do \
      for host in repo.maven.apache.org repo1.maven.org; do \
        rm -f agent.jar; \
        if curl --fail --silent --show-error --location --connect-timeout 15 --max-time 120 \
              --output agent.jar "https://${host}/${path}" \
           && echo "${AGENT_SHA256}  agent.jar" | sha256sum -c -; then \
          exit 0; \
        fi; \
        echo "attempt ${attempt} from ${host} failed or did not verify" >&2; \
      done; \
      sleep $((attempt * 5)); \
    done; \
    echo "could not download a verified ${file}" >&2; \
    exit 1
COPY backend/docker-entrypoint.sh /download/entrypoint.sh
RUN sh -n /download/entrypoint.sh

FROM eclipse-temurin:17.0.21.1_2-jre-jammy@sha256:fd8fcfc0a08450cb9989b780d5c2d4e62d10d94bb7a0624e41d5431dc09fbaf9 AS runtime
RUN groupadd --system --gid 10001 sluice \
    && useradd --system --uid 10001 --gid sluice --home-dir /app --shell /usr/sbin/nologin sluice
WORKDIR /app
COPY --from=agent --chmod=644 /download/agent.jar /app/applicationinsights-agent.jar
COPY --from=agent --chmod=755 /download/entrypoint.sh /app/entrypoint.sh
# Layers are ordered least to most frequently changing so code-only changes reuse the dependency layers.
COPY --from=build --chown=10001:10001 /workspace/layers/dependencies/ ./
COPY --from=build --chown=10001:10001 /workspace/layers/spring-boot-loader/ ./
COPY --from=build --chown=10001:10001 /workspace/layers/snapshot-dependencies/ ./
COPY --from=build --chown=10001:10001 /workspace/layers/application/ ./
COPY --from=build --chown=10001:10001 /workspace/LICENSE /workspace/THIRD_PARTY_NOTICES.md /licenses/
USER 10001:10001
ENTRYPOINT ["/app/entrypoint.sh"]

FROM runtime AS worker
# 2 GiB container (infra/terraform/container-apps.tf): 75% heap leaves ~512 MiB for metaspace, threads and native WebP buffers.
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0 -XX:+ExitOnOutOfMemoryError -Duser.timezone=UTC" \
    SPRING_PROFILES_ACTIVE=production \
    SLUICE_RUNTIME_MODE=worker \
    SPRING_FLYWAY_ENABLED=false \
    SPRING_MAIN_WEB_APPLICATION_TYPE=none
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["bash", "-c", "kill -0 1"]

FROM runtime AS api
# 1 GiB container: 60% heap leaves ~410 MiB of headroom for non-heap memory.
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=60.0 -XX:+ExitOnOutOfMemoryError -Duser.timezone=UTC" \
    SPRING_PROFILES_ACTIVE=production \
    SLUICE_RUNTIME_MODE=api
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
    CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/8080 && printf "GET /actuator/health/readiness HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n" >&3 && IFS= read -r status <&3 && [[ "$status" == *" 200 "* ]]'

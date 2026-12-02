FROM golang:1.27.4-alpine3.24 AS gosu
RUN CGO_ENABLED=0 GOBIN=/out go install github.com/tianon/gosu@1.20

FROM postgres:17.12-alpine3.24
# L'image PostgreSQL amont embarque un gosu compilé avec un Go affecté par CVE-2025-68121.
COPY --from=gosu /out/gosu /usr/local/bin/gosu

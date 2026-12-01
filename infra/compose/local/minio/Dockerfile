FROM golang:1.26-alpine AS build
# MinIO RELEASE.2025-10-15T17-29-55Z is distributed as source.
RUN CGO_ENABLED=0 go install github.com/minio/minio@v0.0.0-20251015172955-9e49d5e7a648

FROM alpine:3.24
COPY --from=build /go/bin/minio /usr/local/bin/minio
ENTRYPOINT ["/usr/local/bin/minio"]

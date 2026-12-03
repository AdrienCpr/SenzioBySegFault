FROM golang:1.27.4-alpine3.24 AS build
WORKDIR /src
# MinIO Community est distribué sous forme de code source.
# La version épinglée est RELEASE.2025-10-15T17-29-55Z.
RUN module=github.com/minio/minio@v0.0.0-20251015172955-9e49d5e7a648 \
    && go mod download "$module" \
    && cp -R "$(go env GOMODCACHE)/$module/." . \
    && chmod u+w go.mod go.sum \
    && go get google.golang.org/grpc@v1.84.0 github.com/rabbitmq/amqp091-go@v1.13.0 \
    && CGO_ENABLED=0 go build -trimpath -o /minio .

FROM alpine:3.24.3
COPY --from=build /minio /usr/local/bin/minio
ENTRYPOINT ["minio"]

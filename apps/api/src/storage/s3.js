import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export class S3ObjectStorage {
  constructor({ client, bucket, publicBaseUrl }) {
    this.client = client;
    this.bucket = bucket;
    this.publicBaseUrl = publicBaseUrl.replace(/\/$/, "");
  }

  async put(key, body, contentType) {
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }));
  }

  async delete(key) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  publicUrl(key) {
    return `${this.publicBaseUrl}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }
}

export function createS3ObjectStorageFromEnv() {
  const client = new S3Client({
    endpoint: required("S3_ENDPOINT"),
    region: process.env.S3_REGION || "auto",
    forcePathStyle: true,
    credentials: {
      accessKeyId: required("S3_ACCESS_KEY_ID"),
      secretAccessKey: required("S3_SECRET_ACCESS_KEY"),
    },
  });
  return new S3ObjectStorage({
    client,
    bucket: required("S3_BUCKET"),
    publicBaseUrl: required("S3_PUBLIC_BASE_URL"),
  });
}

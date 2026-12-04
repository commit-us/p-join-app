export class MemoryObjectStorage {
  constructor({ publicBaseUrl = "https://storage.test" } = {}) {
    this.publicBaseUrl = publicBaseUrl.replace(/\/$/, "");
    this.objects = new Map();
  }

  async put(key, body, contentType) {
    this.objects.set(key, { body: Buffer.from(body), contentType });
  }

  async delete(key) {
    this.objects.delete(key);
  }

  publicUrl(key) {
    return `${this.publicBaseUrl}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }
}

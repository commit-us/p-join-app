import Image from "next/image";
import styles from "./chat-widget.module.css";

export default function MessageAttachments({ files = [], chat, client }) {
  if (!files.length || !client.attachmentUrl) return null;
  return <ul className={styles.attachments} aria-label="첨부파일">
    {files.map((file) => <li key={file.id}>
      {file.mediaType.startsWith("image/") && <Image src={client.attachmentUrl(chat, file.id)}
        width={240} height={180} unoptimized alt={file.name} className={styles.attachmentImage} />}
      <a href={client.attachmentUrl(chat, file.id)} download={file.name} target="_blank" rel="noopener noreferrer">
        {file.name} ({(file.sizeBytes / 1024 / 1024).toFixed(2)} MB)
      </a>
    </li>)}
  </ul>;
}

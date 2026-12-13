import Image from "next/image";
import styles from "./ReactionIcon.module.css";

const icons = {
  like: { active: "/ic-heart.svg", inactive: "/ic-heart-outline.svg" },
  bookmark: { active: "/ic-bookmark.svg", inactive: "/ic-bookmark-outline.svg" },
};

export default function ReactionIcon({ kind, active, motion, unoptimized }) {
  const animation = motion?.reaction === kind ? motion : null;
  const src = active ? icons[kind].active : icons[kind].inactive;

  return (
    <span key={animation?.sequence ?? "idle"} className={styles.reactionIcon} data-motion={animation?.name}>
      <Image src={src} width={24} height={24} alt="" unoptimized={unoptimized} />
    </span>
  );
}

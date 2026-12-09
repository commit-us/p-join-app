import styles from "./project-management.module.css";

export const MAX_COLLABORATION_LINKS = 4;

export function validCollaborationUrl(address) {
  const url = /^https?:\/\//i.test(address) && URL.parse(address);
  return Boolean(url && ["https:", "http:"].includes(url.protocol) &&
    !url.username && !url.password && !address.includes("\0"));
}

export default function CollaborationSpace({ links = [], onChange, disabled }) {
  const editing = Boolean(onChange);

  function update(index, field, value) {
    onChange(links.map((link, position) => position === index ? { ...link, [field]: value } : link));
  }

  return (
    <section className={`${styles.panel} ${styles.collaborationPanel}`}>
      <h2>협업 공간</h2>
      <p className={styles.muted}>
        {editing ? "협업에 사용할 링크의 이름과 주소를 입력하세요." : "프로젝트 진행 상황과 작업을 확인하세요."}
      </p>
      {editing ? (
        <>
          {links.map(({ title, url }, index) => {
            const address = url.trim();
            const urlError = address && !validCollaborationUrl(address);
            const missingField = Boolean(title.trim()) !== Boolean(address);
            return (
              <fieldset
                className={styles.collaborationLink}
                key={index}
                aria-label={`협업 링크 ${index + 1}`}
                disabled={disabled}
              >
                <label className={styles.field}>
                  링크 이름
                  <input
                    className={styles.control}
                    value={title}
                    onChange={(event) => update(index, "title", event.target.value)}
                    required
                  />
                </label>
                <label className={styles.field}>
                  링크 주소
                  <input
                    className={styles.control}
                    type="url"
                    placeholder="https://"
                    value={url}
                    onChange={(event) => update(index, "url", event.target.value)}
                    aria-invalid={Boolean(urlError)}
                    aria-describedby={urlError ? `collaboration-link-error-${index}` : undefined}
                    required
                  />
                </label>
                {urlError && (
                  <p className={styles.error} id={`collaboration-link-error-${index}`} role="alert">
                    http:// 또는 https://로 시작하는 주소를 입력해 주세요.
                  </p>
                )}
                {missingField && !urlError && (
                  <p className={styles.muted}>이름과 주소를 모두 입력해 주세요.</p>
                )}
                <button
                  className={styles.button}
                  type="button"
                  aria-label={`협업 링크 ${index + 1} 삭제`}
                  onClick={() => onChange(links.filter((_, position) => position !== index))}
                >
                  삭제
                </button>
              </fieldset>
            );
          })}
          <button
            className={styles.button}
            type="button"
            disabled={disabled || links.length >= MAX_COLLABORATION_LINKS}
            onClick={() => onChange([...links, { title: "", url: "" }])}
          >
            + 링크 추가
          </button>
          <p className={styles.muted}>협업 링크는 최대 {MAX_COLLABORATION_LINKS}개까지 등록할 수 있습니다.</p>
        </>
      ) : links.length ? (
        <dl className={styles.links}>
          {links.map(({ title, url }, index) => (
            <div key={index}>
              <dt>{title}</dt>
              <dd>
                {validCollaborationUrl(url) ? <a href={url} target="_blank" rel="noreferrer">{url}</a> : url}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className={styles.collaborationEmpty}>등록된 협업 링크가 없습니다.</p>
      )}
    </section>
  );
}

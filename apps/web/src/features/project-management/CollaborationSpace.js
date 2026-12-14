import styles from "./project-management.module.css";

export const MAX_COLLABORATION_LINKS = 4;

export function validCollaborationUrl(address) {
  const url = /^https?:\/\//i.test(address) && URL.parse(address);
  return Boolean(url && ["https:", "http:"].includes(url.protocol) &&
    !url.username && !url.password && !address.includes("\0"));
}

export default function CollaborationSpace({ links = [], onChange, disabled, minimumSlots = 0 }) {
  const editing = Boolean(onChange);
  const visibleLinks = editing && links.length < minimumSlots
    ? [...links, ...Array.from({ length: minimumSlots - links.length }, () => ({ title: "", url: "" }))] : links;

  function update(index, field, value) {
    onChange(visibleLinks.map((link, position) => position === index ? { ...link, [field]: value } : link));
  }

  return (
    <section className={`${styles.panel} ${styles.collaborationPanel}`}>
      <div className={styles.collaborationHeading}>
        <h2>협업 공간</h2>
        {editing && (
          <button
            className={styles.button}
            type="button"
            disabled={disabled || visibleLinks.length >= MAX_COLLABORATION_LINKS}
            onClick={() => onChange([...visibleLinks, { title: "", url: "" }])}
          >
            + 링크 추가
          </button>
        )}
      </div>
      <p className={styles.muted}>
        {editing ? "협업에 사용할 링크의 이름과 주소를 입력하세요." : "프로젝트 진행 상황과 작업을 확인하세요."}
      </p>
      {editing ? (
        <>
          {visibleLinks.length > 0 && (
            <div className={styles.collaborationScroll} role="region" aria-label="협업 링크 목록" tabIndex={0}>
              {visibleLinks.map(({ title, url }, index) => {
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
                        required={Boolean(address)}
                      />
                    </label>
                    <label className={styles.field}>
                      링크 주소
                      <textarea
                        className={`${styles.control} ${styles.collaborationAddress}`}
                        inputMode="url"
                        rows={1}
                        wrap="off"
                        placeholder="https://"
                        value={url}
                        onChange={(event) => update(index, "url", event.target.value.replace(/[\r\n]/g, ""))}
                        aria-invalid={Boolean(urlError)}
                        aria-describedby={urlError ? `collaboration-link-error-${index}` : undefined}
                        required={Boolean(title.trim())}
                      />
                    </label>
                    <button
                      className={`${styles.button} ${styles.collaborationRemove}`}
                      type="button"
                      aria-label={`협업 링크 ${index + 1} 삭제`}
                      onClick={() => onChange(visibleLinks.filter((_, position) => position !== index))}
                    >
                      −
                    </button>
                    {urlError && (
                      <p className={styles.error} id={`collaboration-link-error-${index}`} role="alert">
                        http:// 또는 https://로 시작하는 주소를 입력해 주세요.
                      </p>
                    )}
                    {missingField && !urlError && (
                      <p className={styles.muted}>이름과 주소를 모두 입력해 주세요.</p>
                    )}
                  </fieldset>
                );
              })}
            </div>
          )}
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

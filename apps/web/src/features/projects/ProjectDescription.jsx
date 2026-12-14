import Markdown from "react-markdown";
import styles from "./ProjectDescription.module.css";

const components = {
  // Keep the surrounding page title and section heading above user content.
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h4>{children}</h4>,
  h3: ({ children }) => <h5>{children}</h5>,
  h4: ({ children }) => <h6>{children}</h6>,
  h5: ({ children }) => <h6>{children}</h6>,
  a: ({ children, href, title }) => href ? <a href={href} title={title}>{children}</a> : children,
  // Display image labels without making requests to user-supplied hosts.
  img: ({ alt }) => alt,
};

export default function ProjectDescription({ children, className = "" }) {
  return (
    <div className={`${styles.description} ${className}`}>
      <Markdown components={components} skipHtml>{children}</Markdown>
    </div>
  );
}

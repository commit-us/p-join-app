import Markdown from "react-markdown";

const textParagraph = { p: ({ children }) => children };

function inlineText(node) {
  switch (node.type) {
    case "text":
    case "inlineCode":
      return node.value;
    case "image":
    case "imageReference":
      return node.alt ?? "";
    case "break":
      return " ";
    default:
      return node.children?.map(inlineText).join("") ?? "";
  }
}

function firstTextBlock(nodes) {
  for (const node of nodes) {
    const text = node.type === "paragraph" || node.type === "heading"
      ? inlineText(node).replace(/\s+/g, " ").trim()
      : firstTextBlock(node.children ?? []);
    if (text) return text;
  }
  return "";
}

function remarkProjectExcerpt() {
  return (tree) => {
    const paragraphs = tree.children.filter(node => node.type === "paragraph");
    const text = firstTextBlock(paragraphs) || firstTextBlock(tree.children);
    tree.children = text ? [{ type: "paragraph", children: [{ type: "text", value: text }] }] : [];
  };
}

const excerptPlugins = [remarkProjectExcerpt];

export default function ProjectDescriptionExcerpt({ children, className }) {
  return (
    <p className={className}>
      <Markdown components={textParagraph} remarkPlugins={excerptPlugins} skipHtml>
        {children}
      </Markdown>
    </p>
  );
}

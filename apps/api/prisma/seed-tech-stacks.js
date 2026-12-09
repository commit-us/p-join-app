import { prisma } from "../src/db/client.js";

// Initial names and aliases are defined in p-join-docs/tech_stack_catalog.md.
const names = [
  "C", "C++", "C#", "Java", "Python", "JavaScript", "TypeScript", "Go", "Rust", "Swift", "Kotlin",
  "React", "Vue.js", "Angular", "Next.js", "Tailwind CSS", "Vite",
  "Node.js", "Express", "NestJS", "Spring Boot", "Django", "FastAPI", "ASP.NET Core", "Gin",
  "Flutter", "React Native", "SwiftUI", "Jetpack Compose", "Unity", "Unreal Engine",
  "MySQL", "PostgreSQL", "Oracle", "MongoDB", "Redis", "Elasticsearch", "Firebase",
  "Docker", "Kubernetes", "AWS", "GCP", "Azure", "Terraform", "GitHub Actions", "Nginx", "Linux",
  "PyTorch", "TensorFlow", "Pandas", "NumPy", "Apache Spark", "Hugging Face", "LangChain",
];

const aliases = new Map([
  ["React", ["리액트"]],
  ["Python", ["파이썬"]],
  ["JavaScript", ["JS", "자바스크립트"]],
  ["TypeScript", ["TS", "타입스크립트"]],
  ["PostgreSQL", ["Postgres", "포스트그레스"]],
  ["Kubernetes", ["K8s", "쿠버네티스"]],
]);

const logos = new Map([
  ["React", "/tech-stacks/react.svg"],
  ["Python", "/tech-stacks/python.svg"],
]);

async function seedTechStacks(tx) {
  const { count: added } = await tx.techStack.createMany({
    data: names.map((name) => ({
      name, searchKeywords: aliases.get(name)?.join(" "), logoUrl: logos.get(name),
    })),
    skipDuplicates: true,
  });

  const entries = await tx.techStack.findMany({
    where: { name: { in: [...new Set([...aliases.keys(), ...logos.keys()])] } },
    select: { id: true, name: true, searchKeywords: true, logoUrl: true },
  });
  let updated = 0;
  for (const { id, name, searchKeywords, logoUrl } of entries) {
    const existing = new Set(searchKeywords?.toLowerCase().split(/\s+/u));
    const missing = (aliases.get(name) ?? []).filter((alias) => !existing.has(alias.toLowerCase()));
    const logo = logoUrl?.trim() ? undefined : logos.get(name);
    if (!missing.length && !logo) continue;

    await tx.techStack.update({
      where: { id },
      data: {
        searchKeywords: missing.length ? [searchKeywords?.trimEnd(), ...missing].filter(Boolean).join(" ") : undefined,
        logoUrl: logo,
      },
    });
    updated += 1;
  }
  return { added, updated };
}

async function seedWithRetry() {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(seedTechStacks, { isolationLevel: "Serializable" });
    } catch (error) {
      if (attempt === 3 || error.code !== "P2034") throw error;
    }
  }
}

try {
  const { added, updated } = await seedWithRetry();
  console.log(`기술 스택 신규 ${added}건, 검색 별칭·로고 갱신 ${updated}건`);
} finally {
  await prisma.$disconnect();
}

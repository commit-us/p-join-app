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
  ["C", "/tech-stacks/c.svg"],
  ["C++", "/tech-stacks/cpp.svg"],
  ["C#", "/tech-stacks/csharp.svg"],
  ["Java", "/tech-stacks/java.svg"],
  ["Python", "/tech-stacks/python.svg"],
  ["JavaScript", "/tech-stacks/javascript.svg"],
  ["TypeScript", "/tech-stacks/typescript.svg"],
  ["Go", "/tech-stacks/go.svg"],
  ["Rust", "/tech-stacks/rust.svg"],
  ["Swift", "/tech-stacks/swift.svg"],
  ["Kotlin", "/tech-stacks/kotlin.svg"],
  ["React", "/tech-stacks/react.svg"],
  ["Vue.js", "/tech-stacks/vuejs.svg"],
  ["Angular", "/tech-stacks/angular.svg"],
  ["Next.js", "/tech-stacks/nextjs.svg"],
  ["Tailwind CSS", "/tech-stacks/tailwind-css.svg"],
  ["Vite", "/tech-stacks/vite.svg"],
  ["Node.js", "/tech-stacks/nodejs.svg"],
  ["Express", "/tech-stacks/expressjs.svg"],
  ["NestJS", "/tech-stacks/nestjs.svg"],
  ["Spring Boot", "/tech-stacks/spring.svg"],
  ["Django", "/tech-stacks/django.svg"],
  ["FastAPI", "/tech-stacks/fastapi.svg"],
  ["ASP.NET Core", "/tech-stacks/aspnet-core.svg"],
  ["Gin", "/tech-stacks/go-gin.svg"],
  ["Flutter", "/tech-stacks/flutter.svg"],
  ["React Native", "/tech-stacks/react-native.svg"],
  ["SwiftUI", "/tech-stacks/swiftui.svg"],
  ["Jetpack Compose", "/tech-stacks/jetpack-compose.svg"],
  ["Unity", "/tech-stacks/unity.svg"],
  ["Unreal Engine", "/tech-stacks/unreal-engine.svg"],
  ["MySQL", "/tech-stacks/mysql.svg"],
  ["PostgreSQL", "/tech-stacks/postgresql.svg"],
  ["Oracle", "/tech-stacks/oracle-database.svg"],
  ["MongoDB", "/tech-stacks/mongodb.svg"],
  ["Redis", "/tech-stacks/redis.svg"],
  ["Elasticsearch", "/tech-stacks/elasticsearch.svg"],
  ["Firebase", "/tech-stacks/firebase.svg"],
  ["Docker", "/tech-stacks/docker.svg"],
  ["Kubernetes", "/tech-stacks/kubernetes.svg"],
  ["AWS", "/tech-stacks/aws.svg"],
  ["GCP", "/tech-stacks/gcp.svg"],
  ["Azure", "/tech-stacks/microsoft-azure.svg"],
  ["Terraform", "/tech-stacks/terraform.svg"],
  ["GitHub Actions", "/tech-stacks/github-actions.svg"],
  ["Nginx", "/tech-stacks/nginx.svg"],
  ["Linux", "/tech-stacks/linux.svg"],
  ["PyTorch", "/tech-stacks/pytorch.svg"],
  ["TensorFlow", "/tech-stacks/tensorflow.svg"],
  ["Pandas", "/tech-stacks/pandas.svg"],
  ["NumPy", "/tech-stacks/numpy.svg"],
  ["Apache Spark", "/tech-stacks/apache-spark.svg"],
  ["Hugging Face", "/tech-stacks/hugging-face.svg"],
  ["LangChain", "/tech-stacks/langchain.svg"],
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

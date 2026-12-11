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
  ["C", ["씨"]],
  ["C++", ["씨플러스플러스", "씨 플러스 플러스"]],
  ["C#", ["씨샵", "씨샤프"]],
  ["Java", ["자바"]],
  ["Python", ["파이썬"]],
  ["JavaScript", ["JS", "자바스크립트", "자바 스크립트"]],
  ["TypeScript", ["TS", "타입스크립트", "타입 스크립트"]],
  ["Go", ["고", "고랭"]],
  ["Rust", ["러스트"]],
  ["Swift", ["스위프트"]],
  ["Kotlin", ["코틀린"]],
  ["React", ["리액트"]],
  ["Vue.js", ["뷰", "뷰제이에스", "뷰 제이에스"]],
  ["Angular", ["앵귤러"]],
  ["Next.js", ["넥스트", "넥스트제이에스", "넥스트 제이에스"]],
  ["Tailwind CSS", ["테일윈드", "테일윈드 씨에스에스"]],
  ["Vite", ["비트", "바이트"]],
  ["Node.js", ["노드", "노드제이에스", "노드 제이에스"]],
  ["Express", ["익스프레스"]],
  ["NestJS", ["네스트", "네스트제이에스", "네스트 제이에스"]],
  ["Spring Boot", ["스프링부트", "스프링 부트"]],
  ["Django", ["장고"]],
  ["FastAPI", ["패스트에이피아이", "패스트 에이피아이"]],
  ["ASP.NET Core", ["에이에스피닷넷 코어", "에이에스피 닷넷 코어"]],
  ["Gin", ["진"]],
  ["Flutter", ["플러터"]],
  ["React Native", ["리액트네이티브", "리액트 네이티브"]],
  ["SwiftUI", ["스위프트유아이", "스위프트 유아이"]],
  ["Jetpack Compose", ["젯팩컴포즈", "젯팩 컴포즈", "제트팩 컴포즈"]],
  ["Unity", ["유니티"]],
  ["Unreal Engine", ["언리얼엔진", "언리얼 엔진"]],
  ["MySQL", ["마이에스큐엘", "마이 에스큐엘", "마이시퀄"]],
  ["PostgreSQL", ["Postgres", "포스트그레스", "포스트그레에스큐엘", "포스트그레 에스큐엘"]],
  ["Oracle", ["오라클"]],
  ["MongoDB", ["몽고디비", "몽고 디비"]],
  ["Redis", ["레디스"]],
  ["Elasticsearch", ["엘라스틱서치", "엘라스틱 서치"]],
  ["Firebase", ["파이어베이스", "파이어 베이스"]],
  ["Docker", ["도커"]],
  ["Kubernetes", ["K8s", "쿠버네티스", "쿠버네테스"]],
  ["AWS", ["에이더블유에스", "아마존 웹 서비스"]],
  ["GCP", ["지씨피", "지시피", "구글 클라우드"]],
  ["Azure", ["애저", "아주르"]],
  ["Terraform", ["테라폼"]],
  ["GitHub Actions", ["깃허브액션", "깃허브 액션", "깃허브 액션스"]],
  ["Nginx", ["엔진엑스", "엔진 엑스"]],
  ["Linux", ["리눅스"]],
  ["PyTorch", ["파이토치", "파이 토치"]],
  ["TensorFlow", ["텐서플로", "텐서플로우", "텐서 플로우"]],
  ["Pandas", ["판다스", "팬더스"]],
  ["NumPy", ["넘파이", "넘피"]],
  ["Apache Spark", ["아파치스파크", "아파치 스파크"]],
  ["Hugging Face", ["허깅페이스", "허깅 페이스"]],
  ["LangChain", ["랭체인", "랭 체인"]],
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
      name, searchKeywords: aliases.get(name)?.join(", "), logoUrl: logos.get(name),
    })),
    skipDuplicates: true,
  });

  const entries = await tx.techStack.findMany({
    where: { name: { in: [...new Set([...aliases.keys(), ...logos.keys()])] } },
    select: { id: true, name: true, searchKeywords: true, logoUrl: true },
  });
  let updated = 0;
  for (const { id, name, searchKeywords, logoUrl } of entries) {
    // Preserve internal whitespace so duplicate checks match the search predicate.
    // Older seed runs stored one-word aliases with spaces and no commas.
    const existing = (searchKeywords ?? "").toLowerCase().split(",")
      .map((group) => ` ${group.trim()} `);
    const missing = (aliases.get(name) ?? []).filter((alias) =>
      !existing.some((group) => group.includes(` ${alias.toLowerCase()} `)),
    );
    const logo = logoUrl?.trim() ? undefined : logos.get(name);
    if (!missing.length && !logo) continue;

    await tx.techStack.update({
      where: { id },
      data: {
        searchKeywords: missing.length ? [searchKeywords?.trimEnd(), ...missing].filter(Boolean).join(", ") : undefined,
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

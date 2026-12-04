import express from "express";
import { ApiError } from "./errors.js";
import { errorHandler } from "./middleware/error-handler.js";
import { projectsRouter } from "./projects/routes.js";
import { searchTechStacks } from "./tech-stacks/search.js";

const app = express();

app.disable("x-powered-by");

app.get("/health", (_request, response) => {
  response.json({ status: "ok", service: "p-join-api" });
});

app.get("/api/tech-stacks", async (request, response) => {
  try {
    await searchTechStacks(request, response);
  } catch {
    response.status(500).json({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "기술 스택을 조회할 수 없습니다.",
      },
    });
  }
});

app.use("/api/projects", projectsRouter);

app.use("/api", (_request, _response, next) => {
  next(ApiError.fromCode("NOT_FOUND"));
});
app.use(errorHandler);

export default app;

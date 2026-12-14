import type { Express } from "express";
import { z } from "zod";
import { MAX_PROJECT_NAME } from "../../shared/projects.js";
import type { AppDatabase } from "../db.js";
import { ok, routeParam } from "./http.js";

const name = z.string().trim().min(1).max(MAX_PROJECT_NAME);
const createInput = z.object({ name }).strict();
const updateInput = z.object({ name: name.optional(), archived: z.boolean().optional() })
  .strict().refine(input => input.name !== undefined || input.archived !== undefined);
const moveInput = z.object({ projectId: z.uuid().nullable() }).strict();

export function registerProjectRoutes(app: Express, db: AppDatabase) {
  app.get("/api/projects", (_req, res) => res.json(ok(db.projects.list())));
  app.post("/api/projects", (req, res) => {
    const input = createInput.parse(req.body);
    res.status(201).json(ok(db.projects.create(input.name)));
  });
  app.patch("/api/projects/:id", (req, res) => {
    res.json(ok(db.projects.update(routeParam(req.params.id), updateInput.parse(req.body))));
  });
  app.patch("/api/projects/assignments/:kind/:id", (req, res) => {
    const kind = z.enum(["conversation", "board"]).parse(req.params.kind);
    const input = moveInput.parse(req.body);
    res.json(ok(db.projects.assign(kind, routeParam(req.params.id), input.projectId)));
  });
}

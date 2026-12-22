import "reflect-metadata";
import {
  Controller,
  Module,
  Get,
  Post,
  Param,
  Body,
  Req,
  Res,
  HttpCode,
  Catch,
  ArgumentsHost,
  HttpException,
  UnauthorizedException,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { Prisma } from "@prisma/client";
import { Request, Response, NextFunction } from "express";
import express from "express";
import { WebSocketServer } from "ws";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  db,
  authenticate,
  identity,
  sha,
  runCommand,
  commands,
  updates,
  loginBody,
  allow,
} from "./core";
import { snapshot } from "./read";
import "./organization";
import "./inbound";
import "./outbound";
import "./materials";
import "./lights";
import "./erp";
import { reconcile } from "./inventory";
import { scan } from "./catalog";
import { PlatformApi } from "./platform";
const prod = process.env.NODE_ENV === "production";
const warehouseCookie =
  process.env.SWOS_DESKTOP === "1"
    ? "swos_desktop"
    : process.env.SWOS_PICKLAB === "1"
      ? "swos_picklab"
      : "swos";
const warehouseCookiePattern = new RegExp(
  "(?:^|; *)" + warehouseCookie + "=([a-f0-9]{64})(?:;|$)",
);
const token = (req: { headers: { cookie?: string } }) =>
  req.headers.cookie?.match(warehouseCookiePattern)?.[1] || "";
@Catch()
class Errors {
  catch(e: any, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    let status = 500,
      message = "Request failed";
    if (e instanceof z.ZodError) {
      status = 400;
      message = e.issues
        .map((x) => x.path.join(".") + " " + x.message)
        .join(", ");
    } else if (e instanceof HttpException) {
      status = e.getStatus();
      message = e.message;
    } else if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2003", "P2025", "P2034"].includes(e.code)
    ) {
      status = 409;
      message =
        e.code === "P2002"
          ? "This code or record already exists"
          : "Record conflict. Refresh and retry.";
    } else
      console.error(
        JSON.stringify({ at: new Date(), status, code: e.code, type: e.name }),
      );
    response.status(status).json({ status, message });
  }
}
@Controller("api/v1")
class Api {
  @Get("health") async health() {
    await db.$queryRaw`SELECT 1`;
    return { status: "ok" };
  }
  @Post("auth/login")
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, expires } = await authenticate(body);
    res.cookie(warehouseCookie, token, {
      httpOnly: true,
      sameSite: "strict",
      secure: prod,
      expires,
      path: "/",
    });
    return { expires };
  }
  @Post("auth/logout")
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await db.session.updateMany({
      where: { token: sha(token(req)) },
      data: { expires: new Date() },
    });
    res.clearCookie(warehouseCookie, { path: "/" });
    return { ok: true };
  }
  @Get("reconcile") async review(@Req() req: Request) {
    return db.$transaction(
      async (t) => reconcile(await identity(t, { token: sha(token(req)) })),
      { isolationLevel: "RepeatableRead" },
    );
  }
  @Get("state") async state(@Req() req: Request) {
    return db.$transaction(
      async (t) => snapshot(await identity(t, { token: sha(token(req)) })),
      { isolationLevel: "RepeatableRead", timeout: 15000 },
    );
  }
  @Get("scan/:code") async lookup(
    @Req() req: Request,
    @Param("code") code: string,
  ) {
    return db.$transaction(async (t) =>
      scan(await identity(t, { token: sha(token(req)) }), code),
    );
  }
  @Post(":action") async mutate(
    @Req() req: Request,
    @Param("action") action: string,
    @Body() body: unknown,
  ) {
    if (!token(req)) throw new UnauthorizedException();
    allow(action !== "button");
    return runCommand(
      token(req),
      req.get("Idempotency-Key") || "",
      action,
      body,
    );
  }
}
@Module({ controllers: [Api, PlatformApi] })
class App {}
export async function createApp() {
  const app = await NestFactory.create(App, { logger: ["warn", "error"] });
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "img-src": ["'self'", "data:", "blob:"],
          "upgrade-insecure-requests": prod ? [] : null,
        },
      },
    }),
  );
  app.use("/api/v1", (req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", "no-store");
    if (
      req.method === "POST" &&
      (!req.is("application/json") ||
        req.headers["sec-fetch-site"] === "cross-site")
    ) {
      res.status(403).json({ message: "Same-origin JSON required" });
      return;
    }
    next();
  });
  app.use(
    ["/api/v1/auth/login", "/api/v1/platform/login"],
    rateLimit({
      windowMs: 60000,
      limit: 20,
      standardHeaders: true,
      legacyHeaders: false,
      message: { message: "Wait before signing in again" },
    }),
  );
  app.useGlobalFilters(new Errors());
  const spec = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("Smart Warehouse OS")
      .setVersion("1.0")
      .addCookieAuth(warehouseCookie)
      .build(),
  );
  const body = (s: z.ZodType) => ({
    required: true,
    content: {
      "application/json": {
        schema: z.toJSONSchema(s, {
          io: "input",
          target: "openapi-3.0",
        }) as any,
      },
    },
  });
  spec.paths["/api/v1/auth/login"].post!.requestBody = body(loginBody);
  delete spec.paths["/api/v1/{action}"];
  for (const [name, cmd] of Object.entries(commands))
    if (name !== "button")
      spec.paths["/api/v1/" + name] = {
        post: {
          operationId: name,
          parameters: [
            {
              name: "Idempotency-Key",
              in: "header",
              required: true,
              schema: { type: "string" },
            },
          ],
          requestBody: body(cmd.schema),
          responses: {
            201: { description: "Committed record or previous result" },
            400: { description: "Invalid input" },
            401: { description: "Sign in required" },
            403: { description: "Not authorized" },
            409: { description: "Conflict" },
          },
        },
      };
  SwaggerModule.setup("docs", app, spec);
  app.use("/platform", (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "GET" && req.path === "/")
      return res.sendFile("index.html", { root: "dist" });
    next();
  });
  app.use(express.static("dist"));
  const ws = new WebSocketServer({
    server: app.getHttpServer(),
    path: "/events",
    maxPayload: 1024,
  });
  ws.on("connection", async (socket, req) => {
    try {
      if (
        req.headers.origin &&
        new URL(req.headers.origin).host !== req.headers.host
      )
        throw Error();
      const session = await db.session.findFirstOrThrow({
        where: { token: sha(token(req)), expires: { gt: new Date() } },
      });
      const refresh = () => socket.send("refresh");
      updates.addEventListener(session.tenantId, refresh);
      const timeout = setTimeout(
        () => socket.close(),
        session.expires.getTime() - Date.now(),
      );
      socket.on("close", () => {
        updates.removeEventListener(session.tenantId, refresh);
        clearTimeout(timeout);
      });
    } catch {
      socket.close();
    }
  });
  await app.init();
  return app;
}

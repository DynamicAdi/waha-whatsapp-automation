import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  getCookieOptions,
  hashPassword,
  signAuthToken,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    const userCount = await prisma.user.count();
    const allowRegistration =
      process.env.ALLOW_REGISTRATION === "true" || userCount === 0;

    if (!allowRegistration) {
      return NextResponse.json(
        { error: "Public registration is disabled." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const name =
      typeof body.name === "string" && body.name.trim()
        ? body.name.trim()
        : "Admin";

    if (!email || password.length < 6) {
      return NextResponse.json(
        { error: "Valid email and password (min 6 characters) are required." },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);
    const user = await prisma.user.create({
      data: {
        email,
        name,
        passwordHash,
        role: userCount === 0 ? "admin" : "operator",
      },
    });

    const token = await signAuthToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    const response = NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        },
      },
      { status: 201 }
    );

    const cookieOpts = getCookieOptions();
    response.cookies.set(cookieOpts.name, token, cookieOpts);
    return response;
  } catch (err) {
    console.error("[POST /api/auth/register]", err);
    return NextResponse.json(
      { error: "Registration failed." },
      { status: 500 }
    );
  }
}

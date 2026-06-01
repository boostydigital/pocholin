"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import Image from "next/image";

const NAV = [
  { href: "/inbox", label: "Inbox" },
  { href: "/leads", label: "Leads" },
  { href: "/voz", label: "Voz Pocholin" },
  { href: "/kb", label: "Knowledge Base" },
  { href: "/verticales", label: "Verticales" },
  { href: "/outcomes", label: "Outcomes" },
  { href: "/dreams", label: "Dreams" },
  { href: "/alerts", label: "Alerts" },
  { href: "/settings", label: "Settings" },
];

function NavLinks({
  alertsCount,
  onNavigate,
}: {
  alertsCount: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav className="flex-1 space-y-1 px-3 py-4">
      {NAV.map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors ${
              active
                ? "bg-pocholin-blue font-medium text-white"
                : "text-neutral-600 hover:bg-neutral-100"
            }`}
          >
            <span>{item.label}</span>
            {item.href === "/alerts" && alertsCount > 0 && (
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  active ? "bg-white text-neutral-900" : "bg-red-100 text-red-700"
                }`}
              >
                {alertsCount}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export function SidebarNav({
  email,
  alertsCount,
}: {
  email: string;
  alertsCount: number;
}) {
  return (
    <aside className="hidden w-64 flex-col border-r border-neutral-200 bg-white lg:flex">
      <div className="border-b border-neutral-200 px-5 py-4">
        <Image src="/logopocholin.png" alt="Pocholin" width={120} height={36} className="h-9 w-auto" />
        <p className="mt-1.5 truncate text-xs text-neutral-400">{email}</p>
      </div>
      <NavLinks alertsCount={alertsCount} />
      <form
        action="/auth/signout"
        method="post"
        className="border-t border-neutral-200 p-3"
      >
        <button
          type="submit"
          className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50"
        >
          Cerrar sesión
        </button>
      </form>
    </aside>
  );
}

export function MobileNav({
  email,
  alertsCount,
}: {
  email: string;
  alertsCount: number;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-neutral-200 bg-white px-4 lg:hidden">
        <Image src="/logopocholin.png" alt="Pocholin" width={100} height={30} className="h-8 w-auto" />
        <button
          type="button"
          aria-label="Abrir menú"
          onClick={() => setOpen(true)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-300 text-neutral-700 transition-colors hover:bg-neutral-50"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setOpen(false)}
          />
          <div className="absolute left-0 top-0 flex h-full w-72 flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4">
              <div className="min-w-0">
                <Image src="/logopocholin.png" alt="Pocholin" width={100} height={30} className="h-8 w-auto" />
                <p className="mt-1 truncate text-xs text-neutral-400">
                  {email}
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar menú"
                onClick={() => setOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <NavLinks
              alertsCount={alertsCount}
              onNavigate={() => setOpen(false)}
            />
            <form
              action="/auth/signout"
              method="post"
              className="border-t border-neutral-200 p-3"
            >
              <button
                type="submit"
                className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50"
              >
                Cerrar sesión
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

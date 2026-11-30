// Link para volver a la sección anterior: chevron en un círculo y el nombre
// de la sección. Al pasar el mouse el chevron se corre a la izquierda.

import Link from "next/link";
import { ChevronLeftIcon } from "@/components/icons";

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="group -ml-1.5 inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3.5 text-sm font-semibold text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
    >
      <span
        aria-hidden
        className="grid h-8 w-8 place-items-center rounded-full bg-neutral-100 transition-transform group-hover:-translate-x-0.5 group-hover:bg-surface dark:bg-neutral-900 dark:group-hover:bg-neutral-800"
      >
        <ChevronLeftIcon width={18} height={18} strokeWidth={2.2} />
      </span>
      <span>
        <span className="sr-only">Volver a </span>
        {label}
      </span>
    </Link>
  );
}

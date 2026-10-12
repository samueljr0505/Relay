This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Styling

Component styles live in a CSS Module next to the component (`person-detail.tsx` → `person-detail.module.css`). Global CSS is limited to what genuinely applies everywhere:

| File | What belongs there |
|---|---|
| `src/app/globals.css` | Imports only: Tailwind and the files below |
| `src/styles/tokens.css` | Design tokens (`--ink`, `--purple`, …) |
| `src/styles/base.css` | Element defaults and app-wide utilities (`.icon`, `.icon-sym`, `.visually-hidden`) |
| `src/styles/actions.css` | Shared button/link looks (`light-action`, `dark-action`, `danger-action`, `link-button`, `linkedin-link`) |

Shared building blocks are components, not class names to copy:

- `components/ui/modal.tsx`: `Modal`, `ModalHeader`, `ModalForm`, `ModalBody`, `ModalFooter`, `ModalButtons`, `ModalNote`
- `components/ui/confirm-dialog.tsx`: "Are you sure?" dialogs
- `components/ui/form.module.css`: form grids, fields, hints, errors (`import form from "@/components/ui/form.module.css"`)
- `components/ui/stage-pill.tsx`, `components/dropdown.tsx` (`variant`, `MenuItem`, `MenuHeading`)
- `components/detail/detail.module.css`: layout shared by the three detail pages

Rules that keep styles independent of load order (Next.js may order CSS chunks differently in production):

- Don't style another component's internals from outside. Add a prop (e.g. `Dropdown`'s `variant`) instead.
- When a component must override a shared default, win on specificity, not on file order. Container defaults in `:where()` (see `modal.module.css`) make that easy.
- Combine classes with `cx()` from `@/lib/cx`.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

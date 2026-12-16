import { Navbar } from "@/components/navbar"
import { Footer } from "@/components/footer"
import { Button } from "@/components/ui/button"
import Link from "next/link"

const highlights = [
  { number: "01", title: "Refined surfaces", description: "Layered translucency, soft borders, and depth that feels at home on any screen." },
  { number: "02", title: "Built for shadcn/ui", description: "Composable building blocks that fit naturally into your existing workflow." },
  { number: "03", title: "Open source", description: "A flexible foundation you can explore, adapt, and make your own." },
]

export default function Home() {
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-40 top-24 h-96 w-96 rounded-full bg-emerald-300/10 blur-[120px]" />
        <div className="absolute -right-40 top-48 h-[30rem] w-[30rem] rounded-full bg-sky-400/10 blur-[140px]" />
        <div className="absolute left-1/2 top-[42rem] h-80 w-80 -translate-x-1/2 rounded-full bg-violet-400/[0.07] blur-[120px]" />
      </div>
      <Navbar />
      <main className="relative z-10 flex-1">
        <section className="container mx-auto flex min-h-[680px] max-w-screen-2xl flex-col justify-center px-4 py-24 md:px-8 lg:py-32">
          <div className="max-w-5xl">
            <div className="glass-soft mb-8 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm text-emerald-100/90">
              <span className="h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_14px_rgba(116,224,160,0.9)]" />
              Open-source glassmorphism UI
            </div>
            <h1 className="text-gradient max-w-5xl text-6xl font-semibold leading-[0.98] tracking-[-0.065em] sm:text-7xl md:text-8xl lg:text-[7.5rem]">
              Interfaces with<br />a little more<br /><span className="italic font-medium">透きとおる</span> depth.
            </h1>
            <p className="mt-9 max-w-2xl text-lg leading-8 text-slate-300/75 sm:text-xl">
              A glassmorphism component library for shadcn/ui. Thoughtful surfaces,
              subtle light, and reusable pieces for interfaces that feel alive.
            </p>
            <div className="mt-10 flex flex-col gap-4 sm:flex-row">
              <Button size="lg" className="h-14 rounded-2xl border border-emerald-200/20 bg-gradient-to-b from-emerald-200 to-emerald-400 px-8 text-base font-semibold text-slate-950 shadow-[0_12px_40px_rgba(74,222,128,0.18),inset_0_1px_0_rgba(255,255,255,0.7)] transition-all hover:-translate-y-0.5 hover:brightness-105" asChild>
                <Link href="/music">Open Glass Music <span aria-hidden="true">↗</span></Link>
              </Button>
              <Button size="lg" variant="outline" className="glass-soft h-14 rounded-2xl border-white/15 bg-white/[0.03] px-8 text-base text-slate-100 hover:bg-white/[0.08] hover:text-white" asChild>
                <Link href="/docs">Explore the library</Link>
              </Button>
              <Button size="lg" variant="ghost" className="h-14 rounded-2xl px-6 text-slate-300 hover:bg-white/[0.06] hover:text-white" asChild>
                <Link href="/components">Browse components</Link>
              </Button>
            </div>
          </div>
          <div className="mt-20 grid gap-4 md:grid-cols-3">
            {highlights.map((item) => (
              <article key={item.number} className="glass-panel group rounded-3xl p-6 transition duration-300 hover:-translate-y-1 hover:border-emerald-200/25 md:p-7">
                <div className="mb-10 flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-[0.22em] text-emerald-200/70">{item.number}</span>
                  <span className="h-px w-12 bg-gradient-to-r from-emerald-200/50 to-transparent transition-all group-hover:w-20" />
                </div>
                <h2 className="text-xl font-semibold tracking-tight text-white">{item.title}</h2>
                <p className="mt-3 max-w-sm text-sm leading-6 text-slate-300/65">{item.description}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
      <div className="relative z-10"><Footer /></div>
    </div>
  )
}

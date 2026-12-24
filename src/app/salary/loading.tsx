export default function SalaryLoading() {
  return (
    <div className="min-h-dvh bg-[#FAFAFA]" aria-busy="true" role="status">
      <div className="h-16 border-b border-[#E4E4E7] bg-[#FFFFFF]">
        <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="h-7 w-32 animate-pulse rounded-lg bg-[#E4E4E7]" />
          <div className="h-9 w-24 animate-pulse rounded-lg bg-[#E4E4E7]" />
        </div>
      </div>

      <section className="border-b border-[#E4E4E7] bg-[#FFFFFF]">
        <div className="mx-auto max-w-[1120px] space-y-3.5 px-4 py-11 sm:px-6 sm:py-14 lg:px-8">
          <div className="flex flex-wrap gap-2">
            <div className="h-6 w-36 animate-pulse rounded-full bg-[#E4E4E7]" />
            <div className="h-6 w-40 animate-pulse rounded-full bg-[#E4E4E7]" />
          </div>
          <div className="h-10 w-96 max-w-full animate-pulse rounded-lg bg-[#E4E4E7]" />
          <div className="h-4 w-full max-w-2xl animate-pulse rounded bg-[#E4E4E7]" />
        </div>
      </section>

      <main className="mx-auto max-w-[1120px] space-y-6 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 lg:col-span-5">
            <div className="space-y-4">
              <div className="h-6 w-48 animate-pulse rounded bg-[#E4E4E7]" />
              <div className="h-11 w-full animate-pulse rounded-lg bg-[#E4E4E7]" />
              <div className="h-11 w-full animate-pulse rounded-lg bg-[#E4E4E7]" />
              <div className="h-11 w-full animate-pulse rounded-lg bg-[#E4E4E7]" />
            </div>
          </div>

          <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 lg:col-span-7">
            <div className="space-y-4">
              <div className="h-6 w-52 animate-pulse rounded bg-[#E4E4E7]" />
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="h-24 animate-pulse rounded-xl bg-[#E4E4E7]" />
                <div className="h-24 animate-pulse rounded-xl bg-[#E4E4E7]" />
                <div className="h-24 animate-pulse rounded-xl bg-[#E4E4E7]" />
              </div>
              <div className="h-40 w-full animate-pulse rounded-xl bg-[#E4E4E7]" />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

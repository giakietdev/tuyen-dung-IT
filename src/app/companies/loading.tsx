export default function CompaniesLoading() {
  return (
    <div className="min-h-dvh bg-[#FAFAFA]" aria-busy="true" role="status">
      <div className="h-16 border-b border-[#E4E4E7] bg-[#FFFFFF]">
        <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="h-7 w-32 animate-pulse rounded-lg bg-[#E4E4E7]" />
          <div className="h-9 w-24 animate-pulse rounded-lg bg-[#E4E4E7]" />
        </div>
      </div>

      <section className="border-b border-[#E4E4E7] bg-[#FFFFFF]">
        <div className="mx-auto max-w-[1100px] space-y-3 px-4 py-11 sm:px-6 sm:py-14 lg:px-8">
          <div className="h-6 w-40 animate-pulse rounded-full bg-[#E4E4E7]" />
          <div className="h-10 w-80 max-w-full animate-pulse rounded-lg bg-[#E4E4E7]" />
          <div className="h-4 w-full max-w-xl animate-pulse rounded bg-[#E4E4E7]" />
        </div>
      </section>

      <main className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <div className="mb-6 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="h-10 animate-pulse rounded-lg bg-[#E4E4E7] sm:col-span-2" />
            <div className="h-10 animate-pulse rounded-lg bg-[#E4E4E7]" />
            <div className="h-10 animate-pulse rounded-lg bg-[#E4E4E7]" />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="flex flex-col justify-between gap-4 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5"
            >
              <div className="flex items-start gap-3.5">
                <div className="h-12 w-12 shrink-0 animate-pulse rounded-xl bg-[#E4E4E7]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-5 w-3/4 animate-pulse rounded bg-[#E4E4E7]" />
                  <div className="h-3.5 w-1/2 animate-pulse rounded bg-[#E4E4E7]" />
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-[#E4E4E7] pt-3">
                <div className="h-4 w-28 animate-pulse rounded bg-[#E4E4E7]" />
                <div className="h-4 w-24 animate-pulse rounded bg-[#E4E4E7]" />
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

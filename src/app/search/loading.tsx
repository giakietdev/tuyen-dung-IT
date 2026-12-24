export default function SearchLoading() {
  return (
    <div className="min-h-dvh bg-[#FAFAFA]" aria-busy="true" role="status">
      <div className="h-16 border-b border-[#E4E4E7] bg-[#FFFFFF]">
        <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="h-7 w-32 animate-pulse rounded-lg bg-[#E4E4E7]" />
          <div className="hidden items-center gap-4 md:flex">
            <div className="h-4 w-16 animate-pulse rounded bg-[#E4E4E7]" />
            <div className="h-4 w-20 animate-pulse rounded bg-[#E4E4E7]" />
            <div className="h-4 w-16 animate-pulse rounded bg-[#E4E4E7]" />
          </div>
          <div className="h-9 w-24 animate-pulse rounded-lg bg-[#E4E4E7]" />
        </div>
      </div>

      <main className="mx-auto max-w-[1160px] px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6 space-y-2.5">
          <div className="h-9 w-72 animate-pulse rounded-lg bg-[#E4E4E7]" />
          <div className="h-4 w-full max-w-xl animate-pulse rounded bg-[#E4E4E7]" />
        </div>

        <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="h-10 animate-pulse rounded-lg bg-[#E4E4E7] sm:col-span-2" />
            <div className="h-10 animate-pulse rounded-lg bg-[#E4E4E7]" />
            <div className="h-10 animate-pulse rounded-lg bg-[#E4E4E7]" />
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
          <div className="flex flex-col gap-3">
            <div className="h-5 w-40 animate-pulse rounded bg-[#E4E4E7]" />
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5"
              >
                <div className="flex items-start gap-4">
                  <div className="h-12 w-12 shrink-0 animate-pulse rounded-xl bg-[#E4E4E7]" />
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="h-5 w-3/4 animate-pulse rounded bg-[#E4E4E7]" />
                    <div className="h-4 w-1/2 animate-pulse rounded bg-[#E4E4E7]" />
                    <div className="flex flex-wrap gap-2 pt-1">
                      <div className="h-6 w-16 animate-pulse rounded-md bg-[#E4E4E7]" />
                      <div className="h-6 w-20 animate-pulse rounded-md bg-[#E4E4E7]" />
                      <div className="h-6 w-14 animate-pulse rounded-md bg-[#E4E4E7]" />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <aside className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-5">
            <div className="space-y-3">
              <div className="h-5 w-36 animate-pulse rounded bg-[#E4E4E7]" />
              <div className="h-4 w-full animate-pulse rounded bg-[#E4E4E7]" />
              <div className="h-10 w-full animate-pulse rounded-lg bg-[#E4E4E7]" />
              <div className="h-10 w-full animate-pulse rounded-lg bg-[#E4E4E7]" />
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}

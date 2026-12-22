import PromoBanner from './PromoBanner'
import SidebarAd from './SidebarAd'

export default function DownloadColumns({ children, isPaidUser }) {
  return (
    <div className="mx-auto flex max-w-[1116px] flex-col items-center gap-6 lg:flex-row lg:items-start lg:justify-center">
      <div className="w-full min-w-0 max-w-3xl">{children}</div>
      {!isPaidUser && (
        <aside className="flex w-full max-w-[324px] shrink-0 flex-col items-center gap-4">
          <SidebarAd />
          <PromoBanner bannerId="invoiceo" />
          <PromoBanner slot={1} excludeId="invoiceo" />
        </aside>
      )}
    </div>
  )
}

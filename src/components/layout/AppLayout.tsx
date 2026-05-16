import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import TopBar from './TopBar'
import CommandPalette from './CommandPalette'
import ForexBanner from '../../core/forex/ForexBanner'
import RealtimeSync from '../../core/RealtimeSync'
import PWAInstallPrompt from '../ui/PWAInstallPrompt'

export default function AppLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <div className="flex h-screen overflow-hidden erp-chrome">
      <RealtimeSync />
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        <div className="no-print shrink-0">
          <TopBar onMenuClick={() => setSidebarOpen(true)} />
          <ForexBanner />
        </div>
        <main className="erp-main-surface flex-1 overflow-y-auto p-4 sm:p-6 text-[#1F2937]">
          <Outlet />
        </main>
      </div>
      <PWAInstallPrompt />
      <CommandPalette />
    </div>
  )
}

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import css from 'virtual:tanflow-css'
import { useTheme } from 'myspace/components/theme-context'
import { Toaster } from 'tanflow/components/ui/toaster'
import { Toaster as Sonner } from 'tanflow/components/ui/sonner'
import { TooltipProvider } from 'tanflow/components/ui/tooltip'
import { LanguageProvider } from 'tanflow/contexts/LanguageContext'
import Index from 'tanflow/pages/Index'
import { injectCss, SubFrame } from '../myspace/sub-frame'

// TanFlow bên trong chế độ Work của My Space. Dữ liệu đã được tải từ kho trước khi vẽ (cloud-kv).
injectCss('tanflow', css)
const queryClient = new QueryClient()

export default function TanflowRoot() {
  const { theme } = useTheme()
  return (
    <SubFrame name="tanflow" className={theme === 'dark' ? 'dark' : 'light'}>
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <Index />
          </TooltipProvider>
        </LanguageProvider>
      </QueryClientProvider>
    </SubFrame>
  )
}

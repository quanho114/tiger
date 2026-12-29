import type { ReactNode } from 'react'
import { CatalogProvider } from '../features/catalog'
import { TableSessionProvider } from '../features/table-session'
import { CartProvider } from '../features/cart'
import { ConciergeProvider } from '../features/concierge/ConciergeProvider'

interface CustomerProvidersProps {
  children: ReactNode
}

export function CustomerProviders({ children }: CustomerProvidersProps) {
  return (
    <CatalogProvider>
      <TableSessionProvider>
        <CartProvider>
          <ConciergeProvider>{children}</ConciergeProvider>
        </CartProvider>
      </TableSessionProvider>
    </CatalogProvider>
  )
}

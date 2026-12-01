import { Link } from 'react-router-dom'
import { Compass, Home } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { product } from '@/config/product'

export function NotFoundPage() {
  return (
    <div className="page-container">
      <Card className="mx-auto max-w-lg">
        <CardContent className="flex flex-col items-center px-6 py-14 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-secondary">
            <Compass className="size-7 text-slate-400" />
          </span>
          <h2 className="mt-4 text-xl font-semibold text-slate-900">Page not found</h2>
          <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
            That address does not match any screen in {product.name}. The full product map is in
            the sidebar.
          </p>
          <Button asChild className="mt-6">
            <Link to="/dashboard">
              <Home className="size-4" /> Go to dashboard
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}

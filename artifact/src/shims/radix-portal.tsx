import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react'
import * as Real from 'real:@radix-ui/react-portal'

// Radix (hộp thoại, menu, bảng trượt của TanFlow) mặc định gắn vào <body>, tức là ra ngoài khung TanFlow
// và mất CSS đã thu hẹp vào .ms-tanflow. Bản này gắn vào chính khung TanFlow.
type Props = ComponentPropsWithoutRef<typeof Real.Portal>

const host = () => (typeof document === 'undefined' ? undefined : (document.querySelector('.ms-tanflow') as HTMLElement | null) ?? undefined)

export const Portal = forwardRef<ElementRef<typeof Real.Portal>, Props>(function Portal(props, ref) {
  return <Real.Portal {...props} ref={ref} container={props.container ?? host()} />
})
export const Root = Portal

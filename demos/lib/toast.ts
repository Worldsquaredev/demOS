import { useToast as useToastPrimitive } from "@/components/ui/use-toast"

type ToastOptions = {
  title: string
  description?: string
  type?: "success" | "error" | "warning" | "info"
  duration?: number
}

export const useToast = () => {
  const { toast: showToast } = useToastPrimitive()

  const toast = ({
    title,
    description,
    type = "info",
    duration = 5000,
  }: ToastOptions) => {
    showToast({
      title,
      description,
      type,
      duration,
    })
  }

  const success = (title: string, description?: string, duration?: number) =>
    toast({ title, description, type: "success", duration })

  const error = (title: string, description?: string, duration?: number) =>
    toast({ title, description, type: "error", duration })

  const warning = (title: string, description?: string, duration?: number) =>
    toast({ title, description, type: "warning", duration })

  const info = (title: string, description?: string, duration?: number) =>
    toast({ title, description, type: "info", duration })

  return {
    toast,
    success,
    error,
    warning,
    info,
  }
}

import type { ComponentPropsWithoutRef } from 'react'

function controlClass(className?: string) {
  return `form-control${className ? ` ${className}` : ''}`
}

export function FormInput({ className, ...props }: ComponentPropsWithoutRef<'input'>) {
  return <input {...props} className={controlClass(className)} />
}

export function FormTextarea({ className, ...props }: ComponentPropsWithoutRef<'textarea'>) {
  return <textarea {...props} className={controlClass(className)} />
}

export function FormSelect({ className, ...props }: ComponentPropsWithoutRef<'select'>) {
  return <select {...props} className={controlClass(className)} />
}

import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { api, ApiError } from '../api'
import { Alert, Button, Card, TextField } from '../components/ui'

const schema = z
  .object({
    password: z.string().min(10, 'Use at least 10 characters').max(128),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
type Form = z.infer<typeof schema>

export default function ResetPassword() {
  const [params] = useSearchParams()
  const token = params.get('token')
  const [done, setDone] = useState(false)
  const [serverError, setServerError] = useState('')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema) })

  async function onSubmit(values: Form) {
    if (!token) return
    setServerError('')
    try {
      await api.resetPassword(token, values.password)
      setDone(true)
    } catch (e) {
      setServerError(e instanceof ApiError ? e.message : 'Something went wrong.')
    }
  }

  if (!token) {
    return (
      <Card title="Choose a new password">
        <Alert kind="error">This link is invalid or has expired.</Alert>
        <Link to="/forgot-password" className="mt-4 inline-block font-semibold text-brand-700 underline">
          Request a new link
        </Link>
      </Card>
    )
  }

  if (done) {
    return (
      <Card title="Password updated">
        <Alert kind="success">Your password was changed on all devices.</Alert>
        <Link to="/login" className="mt-4 inline-block font-semibold text-brand-700 underline">
          Sign in
        </Link>
      </Card>
    )
  }

  return (
    <Card title="Choose a new password">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && <Alert kind="error">{serverError}</Alert>}
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters."
          error={errors.password?.message}
          {...register('password')}
        />
        <TextField
          label="Repeat new password"
          type="password"
          autoComplete="new-password"
          error={errors.confirm?.message}
          {...register('confirm')}
        />
        <Button type="submit" loading={isSubmitting} className="w-full">
          Update password
        </Button>
      </form>
    </Card>
  )
}

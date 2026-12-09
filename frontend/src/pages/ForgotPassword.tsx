import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { api, ApiError } from '../api'
import { Alert, Button, Card, TextField } from '../components/ui'

const schema = z.object({ email: z.email('Enter a valid email address') })
type Form = z.infer<typeof schema>

export default function ForgotPassword() {
  const [message, setMessage] = useState('')
  const [serverError, setServerError] = useState('')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema) })

  async function onSubmit({ email }: Form) {
    setServerError('')
    try {
      setMessage((await api.forgotPassword(email)).message)
    } catch (e) {
      setServerError(e instanceof ApiError ? e.message : 'Something went wrong.')
    }
  }

  return (
    <Card title="Reset your password" subtitle="We will email you a link to choose a new one.">
      {message ? (
        <Alert kind="success">{message}</Alert>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          {serverError && <Alert kind="error">{serverError}</Alert>}
          <TextField label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
          <Button type="submit" loading={isSubmitting} className="w-full">
            Send reset link
          </Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm">
        <Link to="/login" className="font-semibold text-brand-700 underline">
          Back to sign in
        </Link>
      </p>
    </Card>
  )
}

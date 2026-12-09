import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { api, ApiError } from '../api'
import { Alert, Button, Card, TextField } from '../components/ui'

// Keep in sync with MIN_AGE in the backend settings (placeholder until the PRD decision).
const MIN_AGE = 16

const schema = z.object({
  display_name: z.string().trim().min(2, 'Enter at least 2 characters').max(80),
  email: z.email('Enter a valid email address'),
  password: z.string().min(10, 'Use at least 10 characters').max(128),
  age_confirmed: z.boolean().refine((v) => v, `You must be at least ${MIN_AGE} to register`),
})
type Form = z.infer<typeof schema>

export default function Register() {
  const [done, setDone] = useState(false)
  const [serverError, setServerError] = useState('')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema) })

  async function onSubmit(values: Form) {
    setServerError('')
    try {
      await api.register(values)
      setDone(true)
    } catch (e) {
      setServerError(e instanceof ApiError ? e.message : 'Something went wrong.')
    }
  }

  if (done) {
    return (
      <Card title="Check your email">
        <Alert kind="success">We sent a verification link. Open it to finish creating your account.</Alert>
        <p className="mt-4 text-sm text-slate-600">
          Then{' '}
          <Link to="/login" className="font-semibold text-brand-700 underline">
            sign in
          </Link>
          .
        </p>
      </Card>
    )
  }

  return (
    <Card title="Create your account" subtitle="Free. Takes less than a minute.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && <Alert kind="error">{serverError}</Alert>}
        <TextField label="Name" autoComplete="name" error={errors.display_name?.message} {...register('display_name')} />
        <TextField label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters."
          error={errors.password?.message}
          {...register('password')}
        />
        <div>
          <label className="flex items-start gap-2 text-sm text-slate-800">
            <input type="checkbox" className="mt-0.5 size-4" {...register('age_confirmed')} />
            <span>I am at least {MIN_AGE} years old.</span>
          </label>
          {errors.age_confirmed && <p className="mt-1 text-sm text-red-700">{errors.age_confirmed.message}</p>}
        </div>
        <Button type="submit" loading={isSubmitting} className="w-full">
          Create account
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-600">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-brand-700 underline">
          Sign in
        </Link>
      </p>
    </Card>
  )
}

import {
	ChangeDetectionStrategy,
	Component,
	DestroyRef,
	inject,
	OnInit,
	signal,
	WritableSignal,
} from '@angular/core';
import {
	FormBuilder,
	FormControl,
	ReactiveFormsModule,
	StatusChangeEvent,
	Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HotToastService } from '@ngxpert/hot-toast';
import { Store } from '@ngrx/store';

import { TextInput } from '@components/inputs';
import { PrimaryButton } from '@components/buttons';

import { AppState, AuthTypes, GlobalTypes, IconsTypes, InputsTypes } from '@customTypes';

import { errorMessagesConfig, passwordConfig } from '@configs';

import { CustomValidatorHelper, TypeGuardHelper } from '@helpers';

import { AuthService } from '@services';

import { setSignupEmail } from '@state/signup';

import { Route } from '@enums';

@Component({
	selector: 'ctf-signup-form',
	imports: [TextInput, PrimaryButton, ReactiveFormsModule],
	templateUrl: './signupForm.component.html',
	styleUrl: './signupForm.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignupForm implements OnInit {
	private readonly _formBuilder: FormBuilder = inject(FormBuilder);
	private readonly _destroyRef: DestroyRef = inject(DestroyRef);
	private readonly _authService: AuthService = inject(AuthService);
	private readonly _hotToastService: HotToastService = inject(HotToastService);
	private readonly _store: Store<AppState.IAppState> = inject(Store);
	private readonly _router: Router = inject(Router);

	protected readonly errorMessages: WritableSignal<
		InputsTypes.TErrorMessages<Partial<AuthTypes.IAuthRequest>>
	> = signal<InputsTypes.TErrorMessages<Partial<AuthTypes.IAuthRequest>>>({});

	protected readonly passwordInputType: WritableSignal<InputsTypes.TTextInputType> =
		signal<InputsTypes.TTextInputType>('password');
	protected readonly passwordConfirmationInputType: WritableSignal<InputsTypes.TTextInputType> =
		signal<InputsTypes.TTextInputType>('password');

	protected readonly isRequestLoading: WritableSignal<boolean> = signal<boolean>(false);

	protected readonly signupForm = this._formBuilder.nonNullable.group({
		firstName: ['', [Validators.required, Validators.minLength(3)]],
		lastName: ['', [Validators.minLength(3)]],
		nickname: ['', [Validators.required, Validators.minLength(3)]],
		email: ['', [Validators.required, Validators.email]],
		password: [
			'',
			[
				Validators.required,
				Validators.minLength(6),
				Validators.pattern(passwordConfig.validationRegExp),
			],
		],
		passwordConfirmation: [
			'',
			[Validators.required, CustomValidatorHelper.shouldMatchToField('password')],
		],
	});

	public ngOnInit(): void {
		const controlsEntries = Object.entries(this.signupForm.controls);

		for (const entry of controlsEntries) {
			const [name, control] = entry as [AuthTypes.TAuthRequestFields, FormControl];

			control.events.pipe(takeUntilDestroyed(this._destroyRef)).subscribe((event) => {
				if (TypeGuardHelper.isStatusChangeEvent(event)) {
					this.clearFieldErrorIfValid(name, event);
				}
			});
		}
	}

	protected validateField(fieldName: AuthTypes.TAuthRequestFields): void {
		const control: FormControl = this.signupForm.controls[fieldName];

		const isFieldRequired: boolean = control.hasValidator(Validators.required);
		const hasValue: boolean = Boolean(control.value);
		const hasControlError: boolean = Boolean(this.errorMessages()[fieldName]);

		const shouldAddFieldError: boolean =
			control.invalid && !hasControlError && (isFieldRequired || hasValue);

		if (shouldAddFieldError) {
			this.errorMessages.update(
				(currentValue: InputsTypes.TErrorMessages<Partial<AuthTypes.IAuthRequest>>) => {
					return {
						...currentValue,
						[fieldName]: errorMessagesConfig.signupForm[fieldName],
					};
				},
			);
		}
	}

	protected getFieldError(fieldName: AuthTypes.TAuthRequestFields): string {
		return this.errorMessages()[fieldName] ?? '';
	}

	protected getIsSubmitDisabled(): boolean {
		return this.signupForm.invalid || this.isRequestLoading();
	}

	protected getButtonText(): string {
		return this.isRequestLoading() ? 'Creating your account...' : 'Create Account';
	}

	protected getRightIconName(fieldName: AuthTypes.TAuthRequestFields): IconsTypes.TIconName | null {
		const control: FormControl = this.signupForm.controls[fieldName];

		if (control.valid && control.dirty) {
			return 'checkMark';
		}

		return null;
	}

	protected getPasswordRightIconName(
		fieldName: AuthTypes.TAuthPasswordRequestField,
	): IconsTypes.TIconName {
		if (fieldName === 'password') {
			if (this.passwordInputType() === 'password') {
				return 'eye';
			}

			return 'eyeCrossed';
		}

		if (this.passwordConfirmationInputType() === 'password') {
			return 'eye';
		}

		return 'eyeCrossed';
	}

	protected changePasswordInputType(fieldName: AuthTypes.TAuthPasswordRequestField): void {
		if (fieldName === 'password') {
			this.passwordInputType.update((currentValue: InputsTypes.TTextInputType) =>
				currentValue === 'password' ? 'text' : 'password',
			);
		} else {
			this.passwordConfirmationInputType.update((currentValue: InputsTypes.TTextInputType) =>
				currentValue === 'password' ? 'text' : 'password',
			);
		}
	}

	protected clearFieldErrorIfValid(
		fieldName: AuthTypes.TAuthRequestFields,
		event: StatusChangeEvent,
	): void {
		const errorsCopy = new Map(Object.entries(this.errorMessages()));

		const hasError: boolean = errorsCopy.has(fieldName);

		if (event.status === 'VALID' && hasError) {
			errorsCopy.delete(fieldName);

			this.errorMessages.set(Object.fromEntries(errorsCopy));
		}
	}

	protected async signup(): Promise<void> {
		this.isRequestLoading.set(true);
		this.signupForm.disable({ emitEvent: false });

		try {
			const signupFormValue = this.signupForm.getRawValue();
			const signupData: AuthTypes.IAuthRequest = {
				...signupFormValue,
				lastName: signupFormValue.lastName ? signupFormValue.lastName : undefined,
			};

			await this._authService.signup(signupData);

			this._store.dispatch(setSignupEmail({ signupEmail: signupFormValue.email }));

			await this._router.navigate([Route.ACTIVATE_ACCOUNT]);
		} catch (error: unknown) {
			if (TypeGuardHelper.isHttpErrorResponse(error) && TypeGuardHelper.isApiError(error.error)) {
				this._handleApiError(error.error);
			}
		} finally {
			this.isRequestLoading.set(false);
			this.signupForm.enable({ emitEvent: false });
		}
	}

	private _handleApiError(error: GlobalTypes.IApiError): void {
		const fieldSpecificErrors = error.errors.filter(
			(error: GlobalTypes.IFieldApiError) => error.field !== null,
		);
		const genericErrors = error.errors.filter(
			(error: GlobalTypes.IFieldApiError) => error.field === null,
		);

		fieldSpecificErrors.forEach((fieldApiError: GlobalTypes.IFieldApiError): void => {
			const field: string = fieldApiError.field as string;
			const message: string = fieldApiError.message;

			this.errorMessages.update(
				(currentValue: InputsTypes.TErrorMessages<Partial<AuthTypes.IAuthRequest>>) => {
					return {
						...currentValue,
						[field]: message,
					};
				},
			);
		});

		genericErrors.forEach((error: GlobalTypes.IFieldApiError): void => {
			this._hotToastService.error(error.message);
		});
	}
}

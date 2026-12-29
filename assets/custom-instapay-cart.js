(() => {
  if (window.__madarInstaPayCartInit) return;
  window.__madarInstaPayCartInit = true;

  const DISCOUNT_CODE = 'INSTA10';

  function resolveTargetForm(button) {
    if (!button) return null;
    if (button.form) return button.form;
    const formId = button.getAttribute('form');
    if (formId) return document.getElementById(formId);
    return button.closest('form');
  }

  function applyDiscountMode(form, shouldApplyInstaPay) {
    if (!form) return;

    const existingInputs = form.querySelectorAll('input[name="discount"]');

    if (!shouldApplyInstaPay) {
      existingInputs.forEach((input) => input.remove());
      return;
    }

    if (existingInputs.length > 0) {
      existingInputs[0].value = DISCOUNT_CODE;
      for (let i = 1; i < existingInputs.length; i += 1) {
        existingInputs[i].remove();
      }
      return;
    }

    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'discount';
    input.value = DISCOUNT_CODE;
    form.appendChild(input);
  }

  function handleCheckoutIntent(button, fallbackForm) {
    if (!button) return;
    const isInstaPay = button.hasAttribute('data-instapay-checkout');
    const isCod = button.hasAttribute('data-cod-checkout');
    if (!isInstaPay && !isCod) return;

    const form = resolveTargetForm(button) || fallbackForm;
    applyDiscountMode(form, isInstaPay);
  }

  document.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest?.('button[data-instapay-checkout], button[data-cod-checkout]');
      if (!button || button.disabled) return;
      handleCheckoutIntent(button, null);
    },
    true
  );

  document.addEventListener(
    'submit',
    (event) => {
      const submitter = event.submitter;
      if (!submitter) return;
      handleCheckoutIntent(submitter, event.target);
    },
    true
  );
})();

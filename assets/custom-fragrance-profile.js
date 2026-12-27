(() => {
  if (customElements.get('custom-fragrance-profile')) return;

  const TRANSITION_FALLBACK_MS = 350;

  class CustomFragranceProfile extends HTMLElement {
    constructor() {
      super();
      this.sectionId = '';
      this.singleOpen = false;
      this.items = [];
      this.itemState = new WeakMap();
      this.reducedMotionMql = window.matchMedia('(prefers-reduced-motion: reduce)');

      this.boundOnTriggerClick = this.onTriggerClick.bind(this);
      this.boundOnTriggerKeydown = this.onTriggerKeydown.bind(this);
      this.boundOnSectionLoad = this.onSectionLoad.bind(this);
      this.boundOnBlockSelect = this.onBlockSelect.bind(this);
    }

    connectedCallback() {
      this.sectionId = this.dataset.sectionId || '';
      this.singleOpen = this.dataset.singleOpen === 'true';

      this.bindItems();

      document.addEventListener('shopify:section:load', this.boundOnSectionLoad);
      document.addEventListener('shopify:block:select', this.boundOnBlockSelect);
    }

    disconnectedCallback() {
      this.unbindItems();

      document.removeEventListener('shopify:section:load', this.boundOnSectionLoad);
      document.removeEventListener('shopify:block:select', this.boundOnBlockSelect);
    }

    bindItems() {
      this.unbindItems();
      this.items = Array.from(this.querySelectorAll('[data-cfp-item]'));

      this.items.forEach((item) => {
        const trigger = item.querySelector('[data-cfp-trigger]');
        if (!trigger) return;
        trigger.addEventListener('click', this.boundOnTriggerClick);
        trigger.addEventListener('keydown', this.boundOnTriggerKeydown);
      });
    }

    unbindItems() {
      this.items.forEach((item) => {
        const trigger = item.querySelector('[data-cfp-trigger]');
        if (trigger) {
          trigger.removeEventListener('click', this.boundOnTriggerClick);
          trigger.removeEventListener('keydown', this.boundOnTriggerKeydown);
        }
        this.clearAnimation(item);
      });
      this.items = [];
    }

    onTriggerClick(event) {
      const trigger = event.currentTarget;
      const item = trigger.closest('[data-cfp-item]');
      if (!item) return;

      const isOpen = trigger.getAttribute('aria-expanded') === 'true';
      if (isOpen) {
        this.closeItem(item);
      } else {
        this.openItem(item);
      }
    }

    onTriggerKeydown(event) {
      const key = event.key;
      if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') {
        return;
      }

      const triggers = this.items
        .map((item) => item.querySelector('[data-cfp-trigger]'))
        .filter((el) => el && !el.disabled && el.offsetParent !== null);

      if (triggers.length < 2) return;

      const currentIndex = triggers.indexOf(event.currentTarget);
      if (currentIndex === -1) return;

      let nextIndex = currentIndex;
      if (key === 'ArrowDown') {
        nextIndex = (currentIndex + 1) % triggers.length;
      } else if (key === 'ArrowUp') {
        nextIndex = (currentIndex - 1 + triggers.length) % triggers.length;
      } else if (key === 'Home') {
        nextIndex = 0;
      } else if (key === 'End') {
        nextIndex = triggers.length - 1;
      }

      event.preventDefault();
      triggers[nextIndex].focus();
    }

    onSectionLoad(event) {
      if (!this.sectionId || event.detail?.sectionId !== this.sectionId) return;
      this.singleOpen = this.dataset.singleOpen === 'true';
      this.bindItems();
    }

    onBlockSelect(event) {
      if (!this.sectionId || event.detail?.sectionId !== this.sectionId) return;

      const blockId = event.detail?.blockId;
      if (!blockId) return;

      const targetItem = this.items.find((item) => item.dataset.blockId === blockId);
      if (!targetItem) return;

      this.openItem(targetItem);

      const rect = targetItem.getBoundingClientRect();
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
      if (rect.top < 0 || rect.bottom > viewportHeight) {
        targetItem.scrollIntoView({
          behavior: this.reducedMotionMql.matches ? 'auto' : 'smooth',
          block: 'nearest',
        });
      }
    }

    clearAnimation(item) {
      const state = this.itemState.get(item);
      if (!state) return;

      if (state.timerId !== null) {
        window.clearTimeout(state.timerId);
      }
      if (state.panel && state.onTransitionEnd) {
        state.panel.removeEventListener('transitionend', state.onTransitionEnd);
      }
      this.itemState.delete(item);
    }

    openItem(item) {
      const trigger = item.querySelector('[data-cfp-trigger]');
      const panel = item.querySelector('[data-cfp-panel]');
      if (!trigger || !panel) return;

      if (this.singleOpen) {
        this.items.forEach((otherItem) => {
          if (otherItem !== item && otherItem.classList.contains('is-open')) {
            this.closeItem(otherItem);
          }
        });
      }

      this.clearAnimation(item);

      const wasHidden = panel.hidden;
      const startHeight = wasHidden ? 0 : panel.offsetHeight;

      item.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      panel.hidden = false;

      if (this.reducedMotionMql.matches) {
        panel.style.height = '';
        panel.style.opacity = '';
        panel.style.overflow = '';
        return;
      }

      const targetHeight = panel.scrollHeight;

      if (startHeight === targetHeight) {
        panel.style.height = '';
        panel.style.opacity = '';
        panel.style.overflow = '';
        return;
      }

      panel.style.overflow = 'hidden';
      panel.style.height = `${startHeight}px`;
      panel.style.opacity = startHeight === 0 ? '0' : '1';

      // Force reflow so the browser registers the starting height.
      void panel.offsetHeight;

      panel.style.height = `${targetHeight}px`;
      panel.style.opacity = '1';

      const finish = () => {
        this.clearAnimation(item);
        if (item.classList.contains('is-open')) {
          panel.style.height = '';
          panel.style.opacity = '';
          panel.style.overflow = '';
        }
      };

      const onTransitionEnd = (event) => {
        if (event.target === panel && event.propertyName === 'height') {
          finish();
        }
      };

      const timerId = window.setTimeout(finish, TRANSITION_FALLBACK_MS);
      panel.addEventListener('transitionend', onTransitionEnd);
      this.itemState.set(item, { panel, onTransitionEnd, timerId });
    }

    closeItem(item) {
      const trigger = item.querySelector('[data-cfp-trigger]');
      const panel = item.querySelector('[data-cfp-panel]');
      if (!trigger || !panel) return;

      this.clearAnimation(item);

      item.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');

      if (this.reducedMotionMql.matches) {
        panel.hidden = true;
        panel.style.height = '';
        panel.style.opacity = '';
        panel.style.overflow = '';
        return;
      }

      const startHeight = panel.offsetHeight || panel.scrollHeight;
      panel.style.overflow = 'hidden';
      panel.style.height = `${startHeight}px`;
      panel.style.opacity = '1';

      // Force reflow so the browser animates down from the current height.
      void panel.offsetHeight;

      panel.style.height = '0px';
      panel.style.opacity = '0';

      const finish = () => {
        this.clearAnimation(item);
        if (!item.classList.contains('is-open')) {
          panel.hidden = true;
          panel.style.height = '';
          panel.style.opacity = '';
          panel.style.overflow = '';
        }
      };

      const onTransitionEnd = (event) => {
        if (event.target === panel && event.propertyName === 'height') {
          finish();
        }
      };

      const timerId = window.setTimeout(finish, TRANSITION_FALLBACK_MS);
      panel.addEventListener('transitionend', onTransitionEnd);
      this.itemState.set(item, { panel, onTransitionEnd, timerId });
    }
  }

  customElements.define('custom-fragrance-profile', CustomFragranceProfile);
})();

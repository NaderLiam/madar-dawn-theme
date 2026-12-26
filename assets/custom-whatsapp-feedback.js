(() => {
  const DRAG_THRESHOLD = 6;
  const SCROLL_TOLERANCE = 2;
  const SWIPE_THRESHOLD = 45;

  let cachedRtlScrollType = null;

  function detectRtlScrollType() {
    if (cachedRtlScrollType) return cachedRtlScrollType;

    const outer = document.createElement('div');
    const inner = document.createElement('div');

    outer.dir = 'rtl';
    outer.style.width = '4px';
    outer.style.height = '1px';
    outer.style.position = 'fixed';
    outer.style.top = '-9999px';
    outer.style.overflow = 'scroll';
    outer.style.visibility = 'hidden';

    inner.style.width = '8px';
    inner.style.height = '1px';

    outer.appendChild(inner);
    document.body.appendChild(outer);

    let type = 'reverse';
    if (outer.scrollLeft > 0) {
      type = 'default';
    } else {
      outer.scrollLeft = 1;
      if (outer.scrollLeft === 0) {
        type = 'negative';
      }
    }

    document.body.removeChild(outer);
    cachedRtlScrollType = type;
    return type;
  }

  if (!customElements.get('custom-whatsapp-feedback')) {
    customElements.define(
      'custom-whatsapp-feedback',
      class CustomWhatsappFeedback extends HTMLElement {
        constructor() {
          super();
          this.isPointerDown = false;
          this.hasDragged = false;
          this.suppressNextClick = false;
          this.startX = 0;
          this.dragAnchorX = 0;
          this.dragAnchorScroll = 0;
          this.scrollRaf = null;
          this.initRaf = null;
          this.suppressClickTimer = null;
          this.resizeObserver = null;
          this.reducedMotionMql = window.matchMedia('(prefers-reduced-motion: reduce)');

          // Slider controls
          this.prevButtons = [];
          this.nextButtons = [];
          this.dotButtons = [];
          this.controlsBar = null;
          this.counterCurrent = null;
          this.counterTotal = null;

          // Lightbox state
          this.enableLightbox = false;
          this.lightboxItems = [];
          this.lightboxIndex = 0;
          this.isLightboxOpen = false;
          this.isModalTeleported = false;
          this.lastFocusedElement = null;
          this.originalBodyPaddingRight = '';
          this.touchStartX = 0;
          this.touchStartY = 0;

          // Bound slider handlers
          this.boundOnPrevClick = this.onPrevClick.bind(this);
          this.boundOnNextClick = this.onNextClick.bind(this);
          this.boundOnDotClick = this.onDotClick.bind(this);
          this.boundStopControlEvent = (event) => {
            event.stopPropagation();
          };
          this.boundOnScroll = this.onScroll.bind(this);
          this.boundOnResize = this.scheduleUpdateControls.bind(this);
          this.boundOnMediaLoad = this.scheduleUpdateControls.bind(this);
          this.boundOnMouseDown = this.onMouseDown.bind(this);
          this.boundOnMouseMove = this.onMouseMove.bind(this);
          this.boundEndDrag = this.endDrag.bind(this);
          this.boundOnDragStart = this.onDragStart.bind(this);
          this.boundOnClickCapture = this.onClickCapture.bind(this);
          this.boundOnBlockSelect = this.onBlockSelect.bind(this);
          this.boundOnSectionLoad = this.onSectionLoad.bind(this);

          // Bound lightbox handlers
          this.boundOnTriggerClick = this.onTriggerClick.bind(this);
          this.boundOnLightboxClick = this.onLightboxClick.bind(this);
          this.boundOnLightboxKeydown = this.onLightboxKeydown.bind(this);
          this.boundOnLightboxTouchStart = this.onLightboxTouchStart.bind(this);
          this.boundOnLightboxTouchEnd = this.onLightboxTouchEnd.bind(this);
          this.boundOnLightboxClose = () => this.closeLightbox(true);
          this.boundOnLightboxPrev = () => this.navigateLightbox(-1);
          this.boundOnLightboxNext = () => this.navigateLightbox(1);
        }

        connectedCallback() {
          this.track = this.querySelector('[data-slider-track]');
          if (!this.track) return;

          this.prevButtons = Array.from(this.querySelectorAll('[data-slider-prev]'));
          this.nextButtons = Array.from(this.querySelectorAll('[data-slider-next]'));
          this.controlsBar = this.querySelector('[data-slider-controls]');
          this.counterCurrent = this.querySelector('[data-slider-current]');
          this.counterTotal = this.querySelector('[data-slider-total]');
          this.dotButtons = Array.from(this.querySelectorAll('[data-slider-dot]'));
          this.enableLightbox = this.dataset.enableLightbox === 'true';

          this.prevButtons.forEach((button) => {
            button.addEventListener('click', this.boundOnPrevClick);
            button.addEventListener('mousedown', this.boundStopControlEvent);
            button.addEventListener('pointerdown', this.boundStopControlEvent);
          });
          this.nextButtons.forEach((button) => {
            button.addEventListener('click', this.boundOnNextClick);
            button.addEventListener('mousedown', this.boundStopControlEvent);
            button.addEventListener('pointerdown', this.boundStopControlEvent);
          });
          this.dotButtons.forEach((dot) => {
            dot.addEventListener('click', this.boundOnDotClick);
            dot.addEventListener('mousedown', this.boundStopControlEvent);
            dot.addEventListener('pointerdown', this.boundStopControlEvent);
          });

          this.track.addEventListener('scroll', this.boundOnScroll, { passive: true });
          this.track.addEventListener('load', this.boundOnMediaLoad, true);
          this.track.addEventListener('mousedown', this.boundOnMouseDown);
          this.track.addEventListener('mousemove', this.boundOnMouseMove);
          this.track.addEventListener('mouseleave', this.boundEndDrag);
          this.track.addEventListener('dragstart', this.boundOnDragStart);
          this.track.addEventListener('click', this.boundOnClickCapture, true);

          document.addEventListener('shopify:block:select', this.boundOnBlockSelect);
          document.addEventListener('shopify:section:load', this.boundOnSectionLoad);

          if (typeof ResizeObserver === 'function') {
            this.resizeObserver = new ResizeObserver(this.boundOnResize);
            this.resizeObserver.observe(this.track);
            const firstSlide = this.track.querySelector('.custom-whatsapp-feedback__slide');
            if (firstSlide) {
              this.resizeObserver.observe(firstSlide);
            }
          } else {
            window.addEventListener('resize', this.boundOnResize);
          }

          this.setupLightbox();
          this.updateControls();
          this.initRaf = window.requestAnimationFrame(() => {
            this.initRaf = null;
            this.updateControls();
          });
        }

        disconnectedCallback() {
          this.closeLightbox(false);

          this.prevButtons.forEach((button) => {
            button.removeEventListener('click', this.boundOnPrevClick);
            button.removeEventListener('mousedown', this.boundStopControlEvent);
            button.removeEventListener('pointerdown', this.boundStopControlEvent);
          });
          this.nextButtons.forEach((button) => {
            button.removeEventListener('click', this.boundOnNextClick);
            button.removeEventListener('mousedown', this.boundStopControlEvent);
            button.removeEventListener('pointerdown', this.boundStopControlEvent);
          });
          this.dotButtons.forEach((dot) => {
            dot.removeEventListener('click', this.boundOnDotClick);
            dot.removeEventListener('mousedown', this.boundStopControlEvent);
            dot.removeEventListener('pointerdown', this.boundStopControlEvent);
          });
          this.prevButtons = [];
          this.nextButtons = [];
          this.dotButtons = [];

          if (this.track) {
            this.track.removeEventListener('scroll', this.boundOnScroll);
            this.track.removeEventListener('load', this.boundOnMediaLoad, true);
            this.track.removeEventListener('mousedown', this.boundOnMouseDown);
            this.track.removeEventListener('mousemove', this.boundOnMouseMove);
            this.track.removeEventListener('mouseleave', this.boundEndDrag);
            this.track.removeEventListener('dragstart', this.boundOnDragStart);
            this.track.removeEventListener('click', this.boundOnClickCapture, true);
            this.track.classList.remove('is-pressing', 'is-dragging');
          }

          this.teardownLightbox();

          document.removeEventListener('shopify:block:select', this.boundOnBlockSelect);
          document.removeEventListener('shopify:section:load', this.boundOnSectionLoad);
          window.removeEventListener('mouseup', this.boundEndDrag);
          window.removeEventListener('blur', this.boundEndDrag);
          window.removeEventListener('resize', this.boundOnResize);

          if (this.resizeObserver) {
            this.resizeObserver.disconnect();
            this.resizeObserver = null;
          }

          if (this.scrollRaf !== null) {
            window.cancelAnimationFrame(this.scrollRaf);
            this.scrollRaf = null;
          }

          if (this.initRaf !== null) {
            window.cancelAnimationFrame(this.initRaf);
            this.initRaf = null;
          }

          if (this.suppressClickTimer !== null) {
            window.clearTimeout(this.suppressClickTimer);
            this.suppressClickTimer = null;
          }

          this.isPointerDown = false;
          this.hasDragged = false;
          this.suppressNextClick = false;
        }

        isRtl() {
          return window.getComputedStyle(this.track).direction === 'rtl';
        }

        getMaxScroll() {
          return Math.max(0, this.track.scrollWidth - this.track.clientWidth);
        }

        getNormalizedScrollLeft() {
          const maxScroll = this.getMaxScroll();
          if (maxScroll <= 0) return 0;

          if (!this.isRtl()) {
            return Math.min(maxScroll, Math.max(0, this.track.scrollLeft));
          }

          const type = detectRtlScrollType();
          const raw = this.track.scrollLeft;

          if (type === 'negative') {
            return Math.min(maxScroll, Math.max(0, -raw));
          }
          if (type === 'default') {
            return Math.min(maxScroll, Math.max(0, maxScroll - raw));
          }
          return Math.min(maxScroll, Math.max(0, raw));
        }

        setNormalizedScrollLeft(offset, smooth = false) {
          const maxScroll = this.getMaxScroll();
          const clamped = Math.min(maxScroll, Math.max(0, offset));

          let rawLeft = clamped;
          if (this.isRtl()) {
            const type = detectRtlScrollType();
            if (type === 'negative') {
              rawLeft = -clamped;
            } else if (type === 'default') {
              rawLeft = maxScroll - clamped;
            }
          }

          if (smooth) {
            this.track.scrollTo({
              left: rawLeft,
              behavior: this.reducedMotionMql.matches ? 'auto' : 'smooth',
            });
          } else {
            this.track.scrollLeft = rawLeft;
          }
        }

        getSlides() {
          return this.track ? Array.from(this.track.querySelectorAll('.custom-whatsapp-feedback__slide')) : [];
        }

        getStepSize() {
          const slides = this.getSlides();
          if (slides.length >= 2) {
            const distance = Math.abs(
              slides[1].getBoundingClientRect().left - slides[0].getBoundingClientRect().left
            );
            if (distance > 0) return distance;
          }
          if (slides.length >= 1) {
            const width = slides[0].getBoundingClientRect().width;
            if (width > 0) return width;
          }
          return this.track.clientWidth * 0.8;
        }

        getTotalPositions(maxScroll, stepSize) {
          if (maxScroll <= SCROLL_TOLERANCE || stepSize <= 0) return 1;
          const slidesCount = this.getSlides().length || 1;
          const effectiveOverflow = Math.max(0, maxScroll - stepSize * 0.15);
          return Math.min(slidesCount, Math.max(2, Math.ceil(effectiveOverflow / stepSize) + 1));
        }

        getCurrentIndex(current, maxScroll, stepSize, totalPositions) {
          if (totalPositions <= 1 || current <= SCROLL_TOLERANCE) return 0;
          if (current >= maxScroll - SCROLL_TOLERANCE) return totalPositions - 1;
          return Math.min(totalPositions - 1, Math.max(0, Math.round(current / stepSize)));
        }

        scrollToIndex(index) {
          const maxScroll = this.getMaxScroll();
          const stepSize = this.getStepSize();
          const totalPositions = this.getTotalPositions(maxScroll, stepSize);
          const targetIndex = Math.min(totalPositions - 1, Math.max(0, index));
          const targetOffset =
            targetIndex >= totalPositions - 1 ? maxScroll : Math.min(maxScroll, targetIndex * stepSize);
          this.setNormalizedScrollLeft(targetOffset, true);
        }

        onPrevClick(event) {
          event.preventDefault();
          event.stopPropagation();
          const maxScroll = this.getMaxScroll();
          const stepSize = this.getStepSize();
          const totalPositions = this.getTotalPositions(maxScroll, stepSize);
          const currentIndex = this.getCurrentIndex(
            this.getNormalizedScrollLeft(),
            maxScroll,
            stepSize,
            totalPositions
          );
          this.scrollToIndex(currentIndex - 1);
        }

        onNextClick(event) {
          event.preventDefault();
          event.stopPropagation();
          const maxScroll = this.getMaxScroll();
          const stepSize = this.getStepSize();
          const totalPositions = this.getTotalPositions(maxScroll, stepSize);
          const currentIndex = this.getCurrentIndex(
            this.getNormalizedScrollLeft(),
            maxScroll,
            stepSize,
            totalPositions
          );
          this.scrollToIndex(currentIndex + 1);
        }

        onDotClick(event) {
          event.preventDefault();
          event.stopPropagation();
          const targetIndex = Number.parseInt(event.currentTarget.dataset.slideIndex || '0', 10);
          if (Number.isNaN(targetIndex)) return;
          this.scrollToIndex(targetIndex);
        }

        scheduleUpdateControls() {
          if (this.scrollRaf !== null) return;
          this.scrollRaf = window.requestAnimationFrame(() => {
            this.scrollRaf = null;
            this.updateControls();
          });
        }

        onScroll() {
          this.scheduleUpdateControls();
        }

        updateControls() {
          if (!this.track) return;

          const maxScroll = this.getMaxScroll();
          const hasOverflow = maxScroll > SCROLL_TOLERANCE;

          this.classList.toggle('custom-whatsapp-feedback--no-overflow', !hasOverflow);

          this.prevButtons.forEach((button) => {
            button.hidden = !hasOverflow;
          });
          this.nextButtons.forEach((button) => {
            button.hidden = !hasOverflow;
          });
          if (this.controlsBar) {
            this.controlsBar.hidden = !hasOverflow;
          }

          if (!hasOverflow) return;

          const stepSize = this.getStepSize();
          const totalPositions = this.getTotalPositions(maxScroll, stepSize);
          const current = this.getNormalizedScrollLeft();
          const currentIndex = this.getCurrentIndex(current, maxScroll, stepSize, totalPositions);
          const atStart = current <= SCROLL_TOLERANCE;
          const atEnd = current >= maxScroll - SCROLL_TOLERANCE;

          this.prevButtons.forEach((button) => {
            button.disabled = atStart;
          });
          this.nextButtons.forEach((button) => {
            button.disabled = atEnd;
          });

          if (this.counterCurrent) {
            this.counterCurrent.textContent = String(currentIndex + 1);
          }
          if (this.counterTotal) {
            this.counterTotal.textContent = String(totalPositions);
          }

          this.dotButtons.forEach((dot, idx) => {
            dot.hidden = idx >= totalPositions;
            const isActive = idx === currentIndex;
            dot.classList.toggle('is-active', isActive);
            if (isActive) {
              dot.setAttribute('aria-current', 'true');
            } else {
              dot.removeAttribute('aria-current');
            }
          });
        }

        onDragStart(event) {
          event.preventDefault();
        }

        onMouseDown(event) {
          if (event.button !== 0) return;
          if (this.getMaxScroll() <= SCROLL_TOLERANCE) return;
          if (event.target.closest('input, select, textarea')) return;

          this.isPointerDown = true;
          this.hasDragged = false;
          this.startX = event.clientX;
          this.dragAnchorX = event.clientX;
          this.dragAnchorScroll = this.getNormalizedScrollLeft();

          this.track.classList.add('is-pressing');
          window.addEventListener('mouseup', this.boundEndDrag);
          window.addEventListener('blur', this.boundEndDrag);
        }

        onMouseMove(event) {
          if (!this.isPointerDown) return;

          const deltaX = event.clientX - this.startX;
          if (!this.hasDragged) {
            if (Math.abs(deltaX) < DRAG_THRESHOLD) return;

            this.hasDragged = true;
            this.suppressNextClick = true;
            this.dragAnchorX = event.clientX;
            this.dragAnchorScroll = this.getNormalizedScrollLeft();
            this.track.classList.add('is-dragging');
          }

          const moveDelta = event.clientX - this.dragAnchorX;
          const nextOffset = this.isRtl()
            ? this.dragAnchorScroll + moveDelta
            : this.dragAnchorScroll - moveDelta;

          this.setNormalizedScrollLeft(nextOffset, false);
          this.updateControls();
        }

        endDrag() {
          if (!this.isPointerDown) return;

          this.isPointerDown = false;
          window.removeEventListener('mouseup', this.boundEndDrag);
          window.removeEventListener('blur', this.boundEndDrag);

          this.track.classList.remove('is-pressing', 'is-dragging');

          if (this.hasDragged) {
            if (this.suppressClickTimer !== null) {
              window.clearTimeout(this.suppressClickTimer);
            }
            this.suppressClickTimer = window.setTimeout(() => {
              this.suppressNextClick = false;
              this.suppressClickTimer = null;
            }, 0);
            this.hasDragged = false;
          }

          this.updateControls();
        }

        onClickCapture(event) {
          if (!this.suppressNextClick) return;

          event.preventDefault();
          event.stopPropagation();
          this.suppressNextClick = false;

          if (this.suppressClickTimer !== null) {
            window.clearTimeout(this.suppressClickTimer);
            this.suppressClickTimer = null;
          }
        }

        onBlockSelect(event) {
          if (!event.target || !this.contains(event.target)) return;
          const slide = event.target.closest('.custom-whatsapp-feedback__slide');
          if (!slide || !this.track.contains(slide)) return;

          slide.scrollIntoView({
            behavior: this.reducedMotionMql.matches ? 'auto' : 'smooth',
            block: 'nearest',
            inline: 'center',
          });
          this.scheduleUpdateControls();
        }

        onSectionLoad(event) {
          if (event.target && event.target.contains(this)) {
            this.scheduleUpdateControls();
          }
        }

        /* Lightbox */
        setupLightbox() {
          if (!this.enableLightbox) return;

          this.modal = this.querySelector('[data-lightbox-modal]');
          if (!this.modal) return;

          this.lightboxMedia = this.modal.querySelector('[data-lightbox-media]');
          this.lightboxCounter = this.modal.querySelector('[data-lightbox-counter]');
          this.lightboxCloseBtn = this.modal.querySelector('[data-lightbox-close]');
          this.lightboxPrevBtn = this.modal.querySelector('[data-lightbox-prev]');
          this.lightboxNextBtn = this.modal.querySelector('[data-lightbox-next]');
          this.lightboxDetails = this.modal.querySelector('[data-lightbox-details]');
          this.lightboxCaption = this.modal.querySelector('[data-lightbox-caption]');
          this.lightboxAuthor = this.modal.querySelector('[data-lightbox-author]');
          this.lightboxProduct = this.modal.querySelector('[data-lightbox-product]');
          this.lightboxProductTitle = this.modal.querySelector('[data-lightbox-product-title]');

          this.triggers = Array.from(this.querySelectorAll('[data-lightbox-trigger]'));
          this.lightboxItems = this.triggers.map((trigger) => ({
            element: trigger,
            src: trigger.dataset.lightboxSrc || '',
            srcset: trigger.dataset.lightboxSrcset || '',
            alt: trigger.dataset.lightboxAlt || '',
            name: trigger.dataset.lightboxName || '',
            caption: trigger.dataset.lightboxCaption || '',
            productTitle: trigger.dataset.lightboxProductTitle || '',
            productUrl: trigger.dataset.lightboxProductUrl || '',
          }));

          this.triggers.forEach((trigger) => {
            trigger.addEventListener('click', this.boundOnTriggerClick);
          });

          if (this.lightboxCloseBtn) {
            this.lightboxCloseBtn.addEventListener('click', this.boundOnLightboxClose);
          }
          if (this.lightboxPrevBtn) {
            this.lightboxPrevBtn.addEventListener('click', this.boundOnLightboxPrev);
          }
          if (this.lightboxNextBtn) {
            this.lightboxNextBtn.addEventListener('click', this.boundOnLightboxNext);
          }

          this.modal.addEventListener('click', this.boundOnLightboxClick);
          this.modal.addEventListener('touchstart', this.boundOnLightboxTouchStart, { passive: true });
          this.modal.addEventListener('touchend', this.boundOnLightboxTouchEnd, { passive: true });
        }

        teardownLightbox() {
          if (this.triggers) {
            this.triggers.forEach((trigger) => {
              trigger.removeEventListener('click', this.boundOnTriggerClick);
            });
            this.triggers = [];
          }

          if (this.modal) {
            if (this.lightboxCloseBtn) {
              this.lightboxCloseBtn.removeEventListener('click', this.boundOnLightboxClose);
            }
            if (this.lightboxPrevBtn) {
              this.lightboxPrevBtn.removeEventListener('click', this.boundOnLightboxPrev);
            }
            if (this.lightboxNextBtn) {
              this.lightboxNextBtn.removeEventListener('click', this.boundOnLightboxNext);
            }

            this.modal.removeEventListener('click', this.boundOnLightboxClick);
            this.modal.removeEventListener('touchstart', this.boundOnLightboxTouchStart);
            this.modal.removeEventListener('touchend', this.boundOnLightboxTouchEnd);

            if (this.isModalTeleported && this.modal.parentNode === document.body) {
              document.body.removeChild(this.modal);
            }
            this.isModalTeleported = false;
            this.modal = null;
          }
        }

        onTriggerClick(event) {
          const trigger = event.currentTarget;
          const index = Number.parseInt(trigger.dataset.lightboxIndex || '0', 10);
          if (Number.isNaN(index) || index < 0 || index >= this.lightboxItems.length) return;

          this.openLightbox(index, trigger);
        }

        openLightbox(index, opener = null) {
          if (!this.modal || this.lightboxItems.length === 0) return;

          this.lastFocusedElement = opener || document.activeElement;
          this.lightboxIndex = index;

          // Match document direction if modal is moved to body
          if (this.modal.parentNode !== document.body) {
            const direction = this.isRtl() ? 'rtl' : 'ltr';
            this.modal.setAttribute('dir', direction);
            document.body.appendChild(this.modal);
            this.isModalTeleported = true;
          } else {
            this.modal.setAttribute('dir', this.isRtl() ? 'rtl' : 'ltr');
          }

          this.renderLightboxItem();

          if (!this.isLightboxOpen) {
            const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
            this.originalBodyPaddingRight = document.body.style.paddingRight;
            if (scrollbarWidth > 0) {
              document.body.style.paddingRight = `${scrollbarWidth}px`;
            }

            document.documentElement.classList.add('cwf-lightbox-open');
            document.body.classList.add('cwf-lightbox-open');

            this.modal.hidden = false;
            this.isLightboxOpen = true;

            window.requestAnimationFrame(() => {
              if (this.modal && this.isLightboxOpen) {
                this.modal.classList.add('is-open');
              }
            });

            document.addEventListener('keydown', this.boundOnLightboxKeydown);
          }

          if (this.lightboxCloseBtn) {
            this.lightboxCloseBtn.focus();
          }
        }

        closeLightbox(restoreFocus = true) {
          if (!this.isLightboxOpen) return;

          this.isLightboxOpen = false;
          document.removeEventListener('keydown', this.boundOnLightboxKeydown);

          if (this.modal) {
            this.modal.classList.remove('is-open');
            this.modal.hidden = true;
          }

          document.documentElement.classList.remove('cwf-lightbox-open');
          document.body.classList.remove('cwf-lightbox-open');
          document.body.style.paddingRight = this.originalBodyPaddingRight;

          if (
            restoreFocus &&
            this.lastFocusedElement &&
            typeof this.lastFocusedElement.focus === 'function' &&
            document.contains(this.lastFocusedElement)
          ) {
            this.lastFocusedElement.focus();
          }
          this.lastFocusedElement = null;
        }

        navigateLightbox(step) {
          if (!this.isLightboxOpen || this.lightboxItems.length <= 1) return;

          const nextIndex = this.lightboxIndex + step;
          if (nextIndex < 0 || nextIndex >= this.lightboxItems.length) return;

          this.lightboxIndex = nextIndex;
          this.renderLightboxItem();
        }

        renderLightboxItem() {
          const item = this.lightboxItems[this.lightboxIndex];
          if (!item || !this.lightboxMedia) return;

          const img = document.createElement('img');
          img.className = 'custom-whatsapp-feedback__lightbox-img';
          img.alt = item.alt;
          img.decoding = 'async';
          if (item.srcset) {
            img.srcset = item.srcset;
            img.sizes = '(min-width: 750px) 85vw, 94vw';
          }
          img.src = item.src;

          this.lightboxMedia.replaceChildren(img);

          if (this.lightboxCounter) {
            this.lightboxCounter.textContent = `${this.lightboxIndex + 1} / ${this.lightboxItems.length}`;
          }

          const hasMultiple = this.lightboxItems.length > 1;
          if (this.lightboxPrevBtn) {
            this.lightboxPrevBtn.hidden = !hasMultiple;
            this.lightboxPrevBtn.disabled = this.lightboxIndex <= 0;
          }
          if (this.lightboxNextBtn) {
            this.lightboxNextBtn.hidden = !hasMultiple;
            this.lightboxNextBtn.disabled = this.lightboxIndex >= this.lightboxItems.length - 1;
          }

          const hasCaption = Boolean(item.caption);
          const hasAuthor = Boolean(item.name);
          const hasProduct = Boolean(item.productTitle && item.productUrl);

          if (this.lightboxCaption) {
            this.lightboxCaption.textContent = item.caption;
            this.lightboxCaption.hidden = !hasCaption;
          }
          if (this.lightboxAuthor) {
            this.lightboxAuthor.textContent = item.name;
            this.lightboxAuthor.hidden = !hasAuthor;
          }
          if (this.lightboxProduct && this.lightboxProductTitle) {
            if (hasProduct) {
              this.lightboxProduct.href = item.productUrl;
              this.lightboxProductTitle.textContent = item.productTitle;
              this.lightboxProduct.hidden = false;
            } else {
              this.lightboxProduct.removeAttribute('href');
              this.lightboxProductTitle.textContent = '';
              this.lightboxProduct.hidden = true;
            }
          }
          if (this.lightboxDetails) {
            this.lightboxDetails.hidden = !(hasCaption || hasAuthor || hasProduct);
          }
        }

        getLightboxFocusableElements() {
          if (!this.modal) return [];
          return Array.from(
            this.modal.querySelectorAll('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')
          ).filter((el) => !el.hidden && el.offsetParent !== null);
        }

        onLightboxClick(event) {
          if (
            event.target.closest(
              '.custom-whatsapp-feedback__lightbox-img, .custom-whatsapp-feedback__lightbox-btn, .custom-whatsapp-feedback__lightbox-details'
            )
          ) {
            return;
          }
          this.closeLightbox(true);
        }

        onLightboxKeydown(event) {
          if (!this.isLightboxOpen) return;

          if (event.key === 'Escape') {
            event.preventDefault();
            this.closeLightbox(true);
            return;
          }

          if (event.key === 'ArrowRight') {
            event.preventDefault();
            this.navigateLightbox(this.isRtl() ? -1 : 1);
            return;
          }

          if (event.key === 'ArrowLeft') {
            event.preventDefault();
            this.navigateLightbox(this.isRtl() ? 1 : -1);
            return;
          }

          if (event.key === 'Tab') {
            const focusables = this.getLightboxFocusableElements();
            if (focusables.length === 0) return;

            const first = focusables[0];
            const last = focusables[focusables.length - 1];

            if (event.shiftKey) {
              if (document.activeElement === first || !this.modal.contains(document.activeElement)) {
                event.preventDefault();
                last.focus();
              }
            } else if (document.activeElement === last || !this.modal.contains(document.activeElement)) {
              event.preventDefault();
              first.focus();
            }
          }
        }

        onLightboxTouchStart(event) {
          if (!this.isLightboxOpen || event.touches.length !== 1) return;
          this.touchStartX = event.touches[0].clientX;
          this.touchStartY = event.touches[0].clientY;
        }

        onLightboxTouchEnd(event) {
          if (!this.isLightboxOpen || event.changedTouches.length !== 1) return;
          if (this.lightboxItems.length <= 1) return;

          const deltaX = event.changedTouches[0].clientX - this.touchStartX;
          const deltaY = event.changedTouches[0].clientY - this.touchStartY;

          if (Math.abs(deltaX) < SWIPE_THRESHOLD || Math.abs(deltaX) <= Math.abs(deltaY)) {
            return;
          }

          if (deltaX < 0) {
            this.navigateLightbox(this.isRtl() ? -1 : 1);
          } else {
            this.navigateLightbox(this.isRtl() ? 1 : -1);
          }
        }
      }
    );
  }
})();

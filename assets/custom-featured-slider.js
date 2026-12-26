(() => {
  const DRAG_THRESHOLD = 6;
  const SCROLL_TOLERANCE = 2;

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

  if (!customElements.get('custom-featured-slider')) {
    customElements.define(
      'custom-featured-slider',
      class CustomFeaturedSlider extends HTMLElement {
        constructor() {
          super();
          this.isPointerDown = false;
          this.hasDragged = false;
          this.suppressNextClick = false;
          this.startX = 0;
          this.dragAnchorX = 0;
          this.dragAnchorScroll = 0;
          this.scrollRaf = null;
          this.suppressClickTimer = null;
          this.resizeObserver = null;
          this.reducedMotionMql = window.matchMedia('(prefers-reduced-motion: reduce)');

          this.boundOnPrevClick = this.onPrevClick.bind(this);
          this.boundOnNextClick = this.onNextClick.bind(this);
          this.boundOnScroll = this.onScroll.bind(this);
          this.boundOnResize = this.updateArrows.bind(this);
          this.boundOnMouseDown = this.onMouseDown.bind(this);
          this.boundOnMouseMove = this.onMouseMove.bind(this);
          this.boundEndDrag = this.endDrag.bind(this);
          this.boundOnDragStart = this.onDragStart.bind(this);
          this.boundOnClickCapture = this.onClickCapture.bind(this);
        }

        connectedCallback() {
          this.track = this.querySelector('[data-slider-track]');
          if (!this.track) return;

          this.prevButton = this.querySelector('[data-slider-prev]');
          this.nextButton = this.querySelector('[data-slider-next]');

          if (this.prevButton) {
            this.prevButton.addEventListener('click', this.boundOnPrevClick);
          }
          if (this.nextButton) {
            this.nextButton.addEventListener('click', this.boundOnNextClick);
          }

          this.track.addEventListener('scroll', this.boundOnScroll, { passive: true });
          this.track.addEventListener('mousedown', this.boundOnMouseDown);
          this.track.addEventListener('mousemove', this.boundOnMouseMove);
          this.track.addEventListener('mouseleave', this.boundEndDrag);
          this.track.addEventListener('dragstart', this.boundOnDragStart);
          this.track.addEventListener('click', this.boundOnClickCapture, true);

          if (typeof ResizeObserver === 'function') {
            this.resizeObserver = new ResizeObserver(this.boundOnResize);
            this.resizeObserver.observe(this.track);
            const firstSlide = this.track.querySelector('.custom-featured-slider__slide');
            if (firstSlide) {
              this.resizeObserver.observe(firstSlide);
            }
          } else {
            window.addEventListener('resize', this.boundOnResize);
          }

          this.updateArrows();
        }

        disconnectedCallback() {
          if (this.prevButton) {
            this.prevButton.removeEventListener('click', this.boundOnPrevClick);
          }
          if (this.nextButton) {
            this.nextButton.removeEventListener('click', this.boundOnNextClick);
          }

          if (this.track) {
            this.track.removeEventListener('scroll', this.boundOnScroll);
            this.track.removeEventListener('mousedown', this.boundOnMouseDown);
            this.track.removeEventListener('mousemove', this.boundOnMouseMove);
            this.track.removeEventListener('mouseleave', this.boundEndDrag);
            this.track.removeEventListener('dragstart', this.boundOnDragStart);
            this.track.removeEventListener('click', this.boundOnClickCapture, true);
            this.track.classList.remove('is-pressing', 'is-dragging');
          }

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

        getStepSize() {
          const slides = this.track.querySelectorAll('.custom-featured-slider__slide');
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

        onPrevClick(event) {
          event.preventDefault();
          this.setNormalizedScrollLeft(this.getNormalizedScrollLeft() - this.getStepSize(), true);
        }

        onNextClick(event) {
          event.preventDefault();
          this.setNormalizedScrollLeft(this.getNormalizedScrollLeft() + this.getStepSize(), true);
        }

        onScroll() {
          if (this.scrollRaf !== null) return;
          this.scrollRaf = window.requestAnimationFrame(() => {
            this.scrollRaf = null;
            this.updateArrows();
          });
        }

        updateArrows() {
          if (!this.track) return;

          const maxScroll = this.getMaxScroll();
          const hasOverflow = maxScroll > SCROLL_TOLERANCE;

          this.classList.toggle('custom-featured-slider--no-overflow', !hasOverflow);

          if (!this.prevButton || !this.nextButton) return;

          this.prevButton.hidden = !hasOverflow;
          this.nextButton.hidden = !hasOverflow;

          if (!hasOverflow) return;

          const current = this.getNormalizedScrollLeft();
          this.prevButton.disabled = current <= SCROLL_TOLERANCE;
          this.nextButton.disabled = current >= maxScroll - SCROLL_TOLERANCE;
        }

        onDragStart(event) {
          event.preventDefault();
        }

        onMouseDown(event) {
          if (event.button !== 0) return;
          if (this.getMaxScroll() <= SCROLL_TOLERANCE) return;
          if (event.target.closest('button, input, select, textarea')) return;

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
          this.updateArrows();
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

          this.updateArrows();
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
      }
    );
  }
})();

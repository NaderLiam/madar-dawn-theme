(() => {
  const DRAG_THRESHOLD = 6;
  const SCROLL_TOLERANCE = 2;
  const PLAY_EVENT = 'custom-ugc-videos:play';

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

  function createVideoElement(item, { autoplay = true, className = '' } = {}) {
    const video = document.createElement('video');
    video.className = className;
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.setAttribute('controls', '');
    video.setAttribute('playsinline', '');

    if (item.poster) {
      video.poster = item.poster;
    }

    if (item.src) {
      const source = document.createElement('source');
      source.src = item.src;
      if (item.type) {
        source.type = item.type;
      }
      video.appendChild(source);
    }

    if (autoplay) {
      video.autoplay = true;
    }

    return video;
  }

  function destroyVideoElement(video) {
    if (!video) return;
    video.pause();
    video.querySelectorAll('source').forEach((source) => {
      source.removeAttribute('src');
      source.remove();
    });
    video.removeAttribute('src');
    if (typeof video.load === 'function') {
      video.load();
    }
    video.remove();
  }

  if (!customElements.get('custom-ugc-videos')) {
    customElements.define(
      'custom-ugc-videos',
      class CustomUgcVideos extends HTMLElement {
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

          // Playback state
          this.playbackMode = 'lightbox';
          this.triggers = [];
          this.productLinks = [];
          this.inlineCloseButtons = [];
          this.items = [];
          this.activeInlineCard = null;
          this.activeInlineVideo = null;
          this.activeInlineTrigger = null;

          // Lightbox state
          this.modal = null;
          this.lightboxIndex = 0;
          this.lightboxVideo = null;
          this.isLightboxOpen = false;
          this.isModalTeleported = false;
          this.lastFocusedElement = null;
          this.originalBodyPaddingRight = '';

          // Bound handlers
          this.boundOnPrevClick = this.onPrevClick.bind(this);
          this.boundOnNextClick = this.onNextClick.bind(this);
          this.boundOnScroll = this.onScroll.bind(this);
          this.boundOnResize = this.updateArrows.bind(this);
          this.boundOnMouseDown = this.onMouseDown.bind(this);
          this.boundOnMouseMove = this.onMouseMove.bind(this);
          this.boundEndDrag = this.endDrag.bind(this);
          this.boundOnDragStart = this.onDragStart.bind(this);
          this.boundOnClickCapture = this.onClickCapture.bind(this);
          this.boundOnBlockSelect = this.onBlockSelect.bind(this);
          this.boundOnExternalPlay = this.onExternalPlay.bind(this);

          this.boundOnTriggerClick = this.onTriggerClick.bind(this);
          this.boundOnProductLinkClick = this.onProductLinkClick.bind(this);
          this.boundOnInlineCloseClick = this.onInlineCloseClick.bind(this);
          this.boundOnLightboxClick = this.onLightboxClick.bind(this);
          this.boundOnLightboxKeydown = this.onLightboxKeydown.bind(this);
          this.boundOnLightboxClose = () => this.closeLightbox(true);
          this.boundOnLightboxPrev = () => this.navigateLightbox(-1);
          this.boundOnLightboxNext = () => this.navigateLightbox(1);
        }

        connectedCallback() {
          this.track = this.querySelector('[data-slider-track]');
          if (!this.track) return;

          this.prevButton = this.querySelector('[data-slider-prev]');
          this.nextButton = this.querySelector('[data-slider-next]');
          this.playbackMode = this.dataset.playbackMode === 'inline' ? 'inline' : 'lightbox';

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

          document.addEventListener('shopify:block:select', this.boundOnBlockSelect);
          window.addEventListener(PLAY_EVENT, this.boundOnExternalPlay);

          if (typeof ResizeObserver === 'function') {
            this.resizeObserver = new ResizeObserver(this.boundOnResize);
            this.resizeObserver.observe(this.track);
            const firstSlide = this.track.querySelector('.custom-ugc-videos__slide');
            if (firstSlide) {
              this.resizeObserver.observe(firstSlide);
            }
          } else {
            window.addEventListener('resize', this.boundOnResize);
          }

          this.setupVideos();
          this.updateArrows();
        }

        disconnectedCallback() {
          this.stopInlineVideo(false);
          this.closeLightbox(false);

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

          this.teardownVideos();

          document.removeEventListener('shopify:block:select', this.boundOnBlockSelect);
          window.removeEventListener(PLAY_EVENT, this.boundOnExternalPlay);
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

        /* Slider & RTL helpers */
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
          const slides = this.track.querySelectorAll('.custom-ugc-videos__slide');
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

          this.classList.toggle('custom-ugc-videos--no-overflow', !hasOverflow);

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
          if (event.target.closest('input, select, textarea, video')) return;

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

        onBlockSelect(event) {
          if (!event.target || !this.contains(event.target)) return;
          const slide = event.target.closest('.custom-ugc-videos__slide');
          if (!slide || !this.track.contains(slide)) return;

          slide.scrollIntoView({
            behavior: this.reducedMotionMql.matches ? 'auto' : 'smooth',
            block: 'nearest',
            inline: 'center',
          });
        }

        /* Video setup & teardown */
        setupVideos() {
          this.triggers = Array.from(this.querySelectorAll('[data-video-trigger]'));
          this.items = this.triggers.map((trigger) => ({
            element: trigger,
            src: trigger.dataset.videoSrc || '',
            type: trigger.dataset.videoType || '',
            poster: trigger.dataset.poster || '',
            caption: trigger.dataset.caption || '',
            creator: trigger.dataset.creator || '',
            productTitle: trigger.dataset.productTitle || '',
            productPrice: trigger.dataset.productPrice || '',
            productUrl: trigger.dataset.productUrl || '',
            productImage: trigger.dataset.productImage || '',
          }));

          this.triggers.forEach((trigger) => {
            trigger.addEventListener('click', this.boundOnTriggerClick);
          });

          this.productLinks = Array.from(this.querySelectorAll('[data-product-link]'));
          this.productLinks.forEach((link) => {
            link.addEventListener('click', this.boundOnProductLinkClick);
          });

          this.inlineCloseButtons = Array.from(this.querySelectorAll('[data-inline-close]'));
          this.inlineCloseButtons.forEach((button) => {
            button.addEventListener('click', this.boundOnInlineCloseClick);
          });

          if (this.playbackMode === 'lightbox') {
            this.setupLightbox();
          }
        }

        teardownVideos() {
          this.triggers.forEach((trigger) => {
            trigger.removeEventListener('click', this.boundOnTriggerClick);
          });
          this.triggers = [];

          this.productLinks.forEach((link) => {
            link.removeEventListener('click', this.boundOnProductLinkClick);
          });
          this.productLinks = [];

          this.inlineCloseButtons.forEach((button) => {
            button.removeEventListener('click', this.boundOnInlineCloseClick);
          });
          this.inlineCloseButtons = [];

          this.teardownLightbox();
        }

        notifyExternalPlay() {
          window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: { source: this } }));
        }

        onExternalPlay(event) {
          if (event.detail && event.detail.source === this) return;
          this.stopInlineVideo(false);
          this.closeLightbox(false);
        }

        onProductLinkClick(event) {
          event.stopPropagation();
        }

        onTriggerClick(event) {
          const trigger = event.currentTarget;
          const index = Number.parseInt(trigger.dataset.videoIndex || '0', 10);
          if (Number.isNaN(index) || index < 0 || index >= this.items.length) return;

          if (this.playbackMode === 'inline') {
            this.playInlineVideo(index, trigger);
          } else {
            this.openLightbox(index, trigger);
          }
        }

        /* Inline playback */
        playInlineVideo(index, trigger) {
          const item = this.items[index];
          const card = trigger.closest('[data-ugc-card]');
          if (!item || !item.src || !card) return;

          const host = card.querySelector('[data-inline-host]');
          const closeBtn = card.querySelector('[data-inline-close]');
          if (!host) return;

          this.stopInlineVideo(false);
          this.notifyExternalPlay();

          const video = createVideoElement(item, {
            autoplay: true,
            className: 'custom-ugc-videos__inline-video',
          });

          host.replaceChildren(video);
          host.hidden = false;
          if (closeBtn) {
            closeBtn.hidden = false;
          }
          card.classList.add('is-playing-inline');

          this.activeInlineCard = card;
          this.activeInlineVideo = video;
          this.activeInlineTrigger = trigger;

          const playPromise = video.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
              // Autoplay may be blocked; native controls remain accessible
            });
          }

          if (closeBtn) {
            closeBtn.focus();
          }
        }

        onInlineCloseClick(event) {
          event.stopPropagation();
          this.stopInlineVideo(true);
        }

        stopInlineVideo(restoreFocus = false) {
          const triggerToFocus = this.activeInlineTrigger;

          if (this.activeInlineVideo) {
            destroyVideoElement(this.activeInlineVideo);
            this.activeInlineVideo = null;
          }

          if (this.activeInlineCard) {
            const host = this.activeInlineCard.querySelector('[data-inline-host]');
            const closeBtn = this.activeInlineCard.querySelector('[data-inline-close]');
            if (host) {
              host.hidden = true;
            }
            if (closeBtn) {
              closeBtn.hidden = true;
            }
            this.activeInlineCard.classList.remove('is-playing-inline');
            this.activeInlineCard = null;
          }

          this.activeInlineTrigger = null;

          if (
            restoreFocus &&
            triggerToFocus &&
            typeof triggerToFocus.focus === 'function' &&
            document.contains(triggerToFocus)
          ) {
            triggerToFocus.focus();
          }
        }

        /* Lightbox playback */
        setupLightbox() {
          this.modal = this.querySelector('[data-lightbox-modal]');
          if (!this.modal) return;

          this.lightboxVideoHost = this.modal.querySelector('[data-lightbox-video-host]');
          this.lightboxCounter = this.modal.querySelector('[data-lightbox-counter]');
          this.lightboxCloseBtn = this.modal.querySelector('[data-lightbox-close]');
          this.lightboxPrevBtn = this.modal.querySelector('[data-lightbox-prev]');
          this.lightboxNextBtn = this.modal.querySelector('[data-lightbox-next]');
          this.lightboxFooter = this.modal.querySelector('[data-lightbox-footer]');
          this.lightboxText = this.modal.querySelector('[data-lightbox-text]');
          this.lightboxCreator = this.modal.querySelector('[data-lightbox-creator]');
          this.lightboxCaption = this.modal.querySelector('[data-lightbox-caption]');
          this.lightboxProduct = this.modal.querySelector('[data-lightbox-product]');
          this.lightboxProductThumb = this.modal.querySelector('[data-lightbox-product-thumb]');
          this.lightboxProductTitle = this.modal.querySelector('[data-lightbox-product-title]');
          this.lightboxProductPrice = this.modal.querySelector('[data-lightbox-product-price]');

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
        }

        teardownLightbox() {
          if (!this.modal) return;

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

          if (this.isModalTeleported && this.modal.parentNode === document.body) {
            document.body.removeChild(this.modal);
          }
          this.isModalTeleported = false;
          this.modal = null;
        }

        openLightbox(index, opener = null) {
          if (!this.modal || this.items.length === 0) return;

          this.stopInlineVideo(false);
          this.notifyExternalPlay();

          this.lastFocusedElement = opener || document.activeElement;
          this.lightboxIndex = index;

          const direction = this.isRtl() ? 'rtl' : 'ltr';
          this.modal.setAttribute('dir', direction);

          if (this.modal.parentNode !== document.body) {
            document.body.appendChild(this.modal);
            this.isModalTeleported = true;
          }

          if (!this.isLightboxOpen) {
            const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
            this.originalBodyPaddingRight = document.body.style.paddingRight;
            if (scrollbarWidth > 0) {
              document.body.style.paddingRight = `${scrollbarWidth}px`;
            }

            document.documentElement.classList.add('cuv-lightbox-open');
            document.body.classList.add('cuv-lightbox-open');

            this.modal.hidden = false;
            this.isLightboxOpen = true;

            window.requestAnimationFrame(() => {
              if (this.modal && this.isLightboxOpen) {
                this.modal.classList.add('is-open');
              }
            });

            document.addEventListener('keydown', this.boundOnLightboxKeydown);
          }

          this.renderLightboxItem();

          if (this.lightboxCloseBtn) {
            this.lightboxCloseBtn.focus();
          }
        }

        closeLightbox(restoreFocus = true) {
          if (!this.isLightboxOpen) return;

          this.isLightboxOpen = false;
          document.removeEventListener('keydown', this.boundOnLightboxKeydown);

          if (this.lightboxVideo) {
            destroyVideoElement(this.lightboxVideo);
            this.lightboxVideo = null;
          }

          if (this.modal) {
            this.modal.classList.remove('is-open');
            this.modal.hidden = true;
          }

          document.documentElement.classList.remove('cuv-lightbox-open');
          document.body.classList.remove('cuv-lightbox-open');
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
          if (!this.isLightboxOpen || this.items.length <= 1) return;

          const nextIndex = this.lightboxIndex + step;
          if (nextIndex < 0 || nextIndex >= this.items.length) return;

          this.lightboxIndex = nextIndex;
          this.renderLightboxItem();
        }

        renderLightboxItem() {
          const item = this.items[this.lightboxIndex];
          if (!item || !this.lightboxVideoHost) return;

          // Destroy previous video so previous audio stops immediately and stream unmounts
          if (this.lightboxVideo) {
            destroyVideoElement(this.lightboxVideo);
            this.lightboxVideo = null;
          }

          const video = createVideoElement(item, {
            autoplay: true,
            className: 'custom-ugc-videos__lightbox-video',
          });

          this.lightboxVideoHost.replaceChildren(video);
          this.lightboxVideo = video;

          const playPromise = video.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
              // Autoplay may be blocked; controls remain available
            });
          }

          if (this.lightboxCounter) {
            this.lightboxCounter.textContent = `${this.lightboxIndex + 1} / ${this.items.length}`;
          }

          const hasMultiple = this.items.length > 1;
          if (this.lightboxPrevBtn) {
            this.lightboxPrevBtn.hidden = !hasMultiple;
            this.lightboxPrevBtn.disabled = this.lightboxIndex <= 0;
          }
          if (this.lightboxNextBtn) {
            this.lightboxNextBtn.hidden = !hasMultiple;
            this.lightboxNextBtn.disabled = this.lightboxIndex >= this.items.length - 1;
          }

          const hasCreator = Boolean(item.creator);
          const hasCaption = Boolean(item.caption);
          const hasText = hasCreator || hasCaption;
          const hasProduct = Boolean(item.productTitle && item.productUrl);

          if (this.lightboxCreator) {
            this.lightboxCreator.textContent = item.creator;
            this.lightboxCreator.hidden = !hasCreator;
          }
          if (this.lightboxCaption) {
            this.lightboxCaption.textContent = item.caption;
            this.lightboxCaption.hidden = !hasCaption;
          }
          if (this.lightboxText) {
            this.lightboxText.hidden = !hasText;
          }

          if (this.lightboxProduct && this.lightboxProductTitle) {
            if (hasProduct) {
              this.lightboxProduct.href = item.productUrl;
              this.lightboxProductTitle.textContent = item.productTitle;
              if (this.lightboxProductPrice) {
                this.lightboxProductPrice.textContent = item.productPrice;
                this.lightboxProductPrice.hidden = !item.productPrice;
              }
              if (this.lightboxProductThumb) {
                if (item.productImage) {
                  const thumb = document.createElement('img');
                  thumb.src = item.productImage;
                  thumb.alt = item.productTitle;
                  thumb.loading = 'lazy';
                  this.lightboxProductThumb.replaceChildren(thumb);
                  this.lightboxProductThumb.hidden = false;
                } else {
                  this.lightboxProductThumb.replaceChildren();
                  this.lightboxProductThumb.hidden = true;
                }
              }
              this.lightboxProduct.hidden = false;
            } else {
              this.lightboxProduct.removeAttribute('href');
              this.lightboxProductTitle.textContent = '';
              if (this.lightboxProductPrice) {
                this.lightboxProductPrice.textContent = '';
              }
              if (this.lightboxProductThumb) {
                this.lightboxProductThumb.replaceChildren();
                this.lightboxProductThumb.hidden = true;
              }
              this.lightboxProduct.hidden = true;
            }
          }

          if (this.lightboxFooter) {
            this.lightboxFooter.hidden = !(hasText || hasProduct);
          }
        }

        getLightboxFocusableElements() {
          if (!this.modal) return [];
          return Array.from(
            this.modal.querySelectorAll('button:not([disabled]), a[href], video[controls], [tabindex]:not([tabindex="-1"])')
          ).filter((el) => !el.hidden && el.offsetParent !== null);
        }

        onLightboxClick(event) {
          if (
            event.target.closest(
              '.custom-ugc-videos__lightbox-player, .custom-ugc-videos__lightbox-btn, .custom-ugc-videos__lightbox-footer'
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

          const isFocusedOnVideo = document.activeElement && document.activeElement.tagName === 'VIDEO';
          if (!isFocusedOnVideo && event.key === 'ArrowRight') {
            event.preventDefault();
            this.navigateLightbox(this.isRtl() ? -1 : 1);
            return;
          }

          if (!isFocusedOnVideo && event.key === 'ArrowLeft') {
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
      }
    );
  }
})();

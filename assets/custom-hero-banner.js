if (!customElements.get('custom-hero-banner')) {
  const PARALLAX_FACTORS = {
    subtle: 0.25,
    medium: 0.5,
    curtain: 0.85,
  };
  const PARALLAX_LEAD_BUFFER_RATIO = 0.06;

  customElements.define(
    'custom-hero-banner',
    class CustomHeroBanner extends HTMLElement {
      constructor() {
        super();
        this.desktopMql = window.matchMedia('(min-width: 750px)');
        this.reducedMotionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.activeSlot = null;
        this.activeVideo = null;
        this.userPaused = false;
        this.hasVideo = false;

        this.parallaxMode = 'none';
        this.disableParallaxMobile = false;
        this.parallaxResizeObserver = null;
        this.parallaxListenersActive = false;
        this.parallaxRaf = null;

        this.boundOnViewportChange = this.onViewportChange.bind(this);
        this.boundOnReducedMotionChange = this.onReducedMotionChange.bind(this);
        this.boundOnToggleClick = this.onToggleClick.bind(this);
        this.boundOnParallaxScroll = this.scheduleParallaxUpdate.bind(this);
      }

      connectedCallback() {
        this.mediaFrame = this.querySelector('.custom-hero-banner__media');
        this.parallaxLayer = this.querySelector('[data-hero-parallax-layer]');
        this.videoHost = this.querySelector('[data-hero-video-host]');
        this.toggleButton = this.querySelector('[data-hero-playback-toggle]');
        this.templates = {
          desktop: this.querySelector('template[data-hero-video-template="desktop"]'),
          mobile: this.querySelector('template[data-hero-video-template="mobile"]'),
        };
        this.hasVideo = Boolean(this.videoHost && (this.templates.desktop || this.templates.mobile));

        this.addMediaQueryListener(this.desktopMql, this.boundOnViewportChange);
        this.addMediaQueryListener(this.reducedMotionMql, this.boundOnReducedMotionChange);

        if (this.hasVideo) {
          if (this.toggleButton) {
            this.toggleButton.addEventListener('click', this.boundOnToggleClick);
          }
          this.syncVideo();
        }

        this.setupParallax();
      }

      disconnectedCallback() {
        if (this.toggleButton) {
          this.toggleButton.removeEventListener('click', this.boundOnToggleClick);
        }

        this.removeMediaQueryListener(this.desktopMql, this.boundOnViewportChange);
        this.removeMediaQueryListener(this.reducedMotionMql, this.boundOnReducedMotionChange);

        this.teardownVideo();
        this.teardownParallax();
      }

      refresh() {
        this.parallaxMode = this.dataset.parallax || 'none';
        this.disableParallaxMobile = this.dataset.parallaxDisableMobile === 'true';

        if (this.hasVideo) {
          this.syncVideo();
        }

        this.syncParallax();
        if (this.isParallaxAllowed()) {
          this.updateParallax();
        }
      }

      addMediaQueryListener(mql, listener) {
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', listener);
        } else if (typeof mql.addListener === 'function') {
          mql.addListener(listener);
        }
      }

      removeMediaQueryListener(mql, listener) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', listener);
        } else if (typeof mql.removeListener === 'function') {
          mql.removeListener(listener);
        }
      }

      getTargetSlot() {
        if (this.desktopMql.matches) {
          return this.templates.desktop ? 'desktop' : null;
        }
        if (this.templates.mobile) return 'mobile';
        return this.templates.desktop ? 'desktop' : null;
      }

      onViewportChange() {
        if (this.hasVideo) {
          this.syncVideo();
        }
        this.syncParallax();
      }

      onReducedMotionChange() {
        if (this.hasVideo) {
          if (this.reducedMotionMql.matches) {
            if (this.activeVideo && !this.activeVideo.paused) {
              this.activeVideo.pause();
            }
            this.updateToggleUI(true);
          } else if (!this.userPaused) {
            this.syncVideo();
          }
        }
        this.syncParallax();
      }

      setupParallax() {
        this.parallaxMode = this.dataset.parallax || 'none';
        this.disableParallaxMobile = this.dataset.parallaxDisableMobile === 'true';
        this.syncParallax();
      }

      isParallaxAllowed() {
        if (!this.parallaxLayer || !this.mediaFrame) return false;
        if (!(this.parallaxMode in PARALLAX_FACTORS)) return false;
        if (this.reducedMotionMql.matches) return false;
        if (this.disableParallaxMobile && !this.desktopMql.matches) return false;
        return true;
      }

      syncParallax() {
        if (!this.isParallaxAllowed()) {
          this.teardownParallax();
          return;
        }

        this.classList.add('is-parallax-active');
        this.attachParallaxListeners();

        if (typeof ResizeObserver === 'function' && !this.parallaxResizeObserver) {
          this.parallaxResizeObserver = new ResizeObserver(() => {
            this.scheduleParallaxUpdate();
          });
          this.parallaxResizeObserver.observe(this.mediaFrame);
        }

        this.updateParallax();
        this.scheduleParallaxUpdate();
      }

      attachParallaxListeners() {
        if (this.parallaxListenersActive) return;
        this.parallaxListenersActive = true;
        window.addEventListener('scroll', this.boundOnParallaxScroll, { passive: true });
        document.addEventListener('scroll', this.boundOnParallaxScroll, { passive: true });
        if (document.body) {
          document.body.addEventListener('scroll', this.boundOnParallaxScroll, { passive: true });
        }
        window.addEventListener('resize', this.boundOnParallaxScroll, { passive: true });
      }

      detachParallaxListeners() {
        if (!this.parallaxListenersActive) return;
        this.parallaxListenersActive = false;
        window.removeEventListener('scroll', this.boundOnParallaxScroll);
        document.removeEventListener('scroll', this.boundOnParallaxScroll);
        if (document.body) {
          document.body.removeEventListener('scroll', this.boundOnParallaxScroll);
        }
        window.removeEventListener('resize', this.boundOnParallaxScroll);
      }

      scheduleParallaxUpdate() {
        if (this.parallaxRaf !== null) return;
        this.parallaxRaf = window.requestAnimationFrame(() => {
          this.parallaxRaf = null;
          this.updateParallax();
        });
      }

      updateParallax() {
        if (!this.isParallaxAllowed()) {
          this.teardownParallax();
          return;
        }

        const rect = this.mediaFrame.getBoundingClientRect();
        const vh = window.innerHeight || document.documentElement.clientHeight;
        if (rect.height <= 0) return;
        if (rect.bottom < -100 || rect.top > vh + 100) return;

        const factor = PARALLAX_FACTORS[this.parallaxMode];
        let offsetY = 0;

        if (rect.top <= 0) {
          offsetY = Math.min(-rect.top * factor, rect.height * factor);
        } else {
          const layerHeight = this.parallaxLayer.offsetHeight;
          const measuredBleed =
            layerHeight > rect.height
              ? (layerHeight - rect.height) / 2
              : rect.height * PARALLAX_LEAD_BUFFER_RATIO;
          const leadBuffer = Math.max(0, measuredBleed - 2);
          const leadProgress = Math.min(1, rect.top / Math.max(vh, 1));
          offsetY = -leadProgress * leadBuffer;
        }

        this.parallaxLayer.style.transform = `translate3d(0, ${offsetY.toFixed(2)}px, 0)`;
      }

      teardownParallax() {
        if (this.parallaxResizeObserver) {
          this.parallaxResizeObserver.disconnect();
          this.parallaxResizeObserver = null;
        }
        this.detachParallaxListeners();
        if (this.parallaxRaf !== null) {
          window.cancelAnimationFrame(this.parallaxRaf);
          this.parallaxRaf = null;
        }
        this.classList.remove('is-parallax-active');
        if (this.parallaxLayer) {
          this.parallaxLayer.style.transform = '';
        }
      }

      onToggleClick() {
        const targetSlot = this.getTargetSlot();
        if (!targetSlot) return;

        if (!this.activeVideo || this.activeSlot !== targetSlot) {
          this.userPaused = false;
          this.mountAndPlay(targetSlot);
          return;
        }

        if (this.activeVideo.paused) {
          this.userPaused = false;
          this.attemptPlay(this.activeVideo);
        } else {
          this.userPaused = true;
          this.activeVideo.pause();
          this.updateToggleUI(true);
        }
      }

      syncVideo() {
        const targetSlot = this.getTargetSlot();

        if (this.toggleButton) {
          this.toggleButton.hidden = !targetSlot;
        }

        if (!targetSlot) {
          this.teardownVideo();
          return;
        }

        if (this.activeSlot !== targetSlot) {
          this.teardownVideo();
        }

        if (this.userPaused || this.reducedMotionMql.matches) {
          this.updateToggleUI(true);
          return;
        }

        if (this.activeVideo && this.activeSlot === targetSlot) {
          if (this.activeVideo.paused) {
            this.attemptPlay(this.activeVideo);
          }
          return;
        }

        this.mountAndPlay(targetSlot);
      }

      mountAndPlay(slot) {
        const template = this.templates[slot];
        if (!template || !this.videoHost) return;

        this.teardownVideo();

        const fragment = template.content.cloneNode(true);
        const video = fragment.querySelector('video');
        if (!video) return;

        video.muted = true;
        video.defaultMuted = true;
        video.loop = true;
        video.playsInline = true;
        video.controls = false;
        video.autoplay = true;
        video.tabIndex = -1;
        video.setAttribute('muted', '');
        video.setAttribute('playsinline', '');
        video.setAttribute('aria-hidden', 'true');

        const markReady = () => {
          video.classList.add('is-ready');
        };

        video.addEventListener('loadedmetadata', () => this.scheduleParallaxUpdate(), { once: true });
        video.addEventListener('loadeddata', markReady, { once: true });
        video.addEventListener('playing', () => {
          markReady();
          this.updateToggleUI(false);
        });
        video.addEventListener('play', () => {
          this.updateToggleUI(false);
        });
        video.addEventListener('pause', () => {
          this.updateToggleUI(true);
        });

        this.videoHost.appendChild(video);
        this.activeSlot = slot;
        this.activeVideo = video;

        this.attemptPlay(video);
      }

      attemptPlay(video) {
        const playPromise = video.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              if (this.activeVideo === video) {
                this.updateToggleUI(false);
              }
            })
            .catch(() => {
              if (this.activeVideo === video) {
                this.updateToggleUI(true);
              }
            });
        } else {
          this.updateToggleUI(video.paused);
        }
      }

      teardownVideo() {
        if (this.activeVideo) {
          this.activeVideo.pause();
          this.activeVideo.querySelectorAll('source').forEach((source) => {
            source.removeAttribute('src');
            source.remove();
          });
          this.activeVideo.removeAttribute('src');
          this.activeVideo.load();
          this.activeVideo.remove();
          this.activeVideo = null;
        }
        this.activeSlot = null;
      }

      updateToggleUI(isPaused) {
        if (!this.toggleButton) return;
        this.toggleButton.classList.toggle('is-paused', isPaused);
        const label = isPaused ? this.toggleButton.dataset.labelPlay : this.toggleButton.dataset.labelPause;
        if (label) {
          this.toggleButton.setAttribute('aria-label', label);
        }
      }
    }
  );
}

if (!window.__customHeroBannerSectionEventsBound) {
  window.__customHeroBannerSectionEventsBound = true;
  document.addEventListener('shopify:section:load', (event) => {
    if (!event.target) return;
    event.target.querySelectorAll('custom-hero-banner').forEach((banner) => {
      if (typeof banner.refresh === 'function') {
        banner.refresh();
      }
    });
  });
  document.addEventListener('shopify:section:reorder', () => {
    document.querySelectorAll('custom-hero-banner').forEach((banner) => {
      if (typeof banner.refresh === 'function') {
        banner.refresh();
      }
    });
  });
  window.addEventListener('load', () => {
    document.querySelectorAll('custom-hero-banner').forEach((banner) => {
      if (typeof banner.scheduleParallaxUpdate === 'function') {
        banner.scheduleParallaxUpdate();
      }
    });
  });
}

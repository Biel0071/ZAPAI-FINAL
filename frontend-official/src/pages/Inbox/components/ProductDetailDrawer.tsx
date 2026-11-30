import React, { useState, useEffect, useMemo } from "react";
import {
  ArrowLeft,
  ShoppingCart,
  ShareNetwork,
  Plus,
  Minus,
  Trash,
  PaperPlaneTilt,
  Check,
  Storefront,
  X,
  Truck,
  WhatsappLogo,
  PencilSimple,
  CaretLeft,
  CaretRight,
  Star,
  Spinner,
  Eye,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "sonner";
import { cn } from "@/core/lib/utils";
import { apiService } from "@/core/services/apiService";
import { getCatalogImageUrl, type CatalogProduct } from "./CatalogSelectorPopover";

export interface CartItem {
  product: CatalogProduct;
  quantity: number;
}

interface ProductDetailDrawerProps {
  product: CatalogProduct | null;
  isOpen: boolean;
  onClose: () => void;
  onEditProduct?: (product: CatalogProduct) => void;
  onProductUpdated?: (product: CatalogProduct) => void;
  onSendProductToChat: (product: CatalogProduct) => void;
  onSendCartOrderToChat: (items: CartItem[], total: number) => void;
  cartItems: CartItem[];
  onAddToCart: (product: CatalogProduct) => void;
  onUpdateCartQuantity: (productId: string, delta: number) => void;
  onRemoveFromCart: (productId: string) => void;
  onClearCart: () => void;
}

export function ProductDetailDrawer({
  product,
  isOpen,
  onClose,
  onEditProduct,
  onProductUpdated,
  onSendProductToChat,
  onSendCartOrderToChat,
  cartItems,
  onAddToCart,
  onUpdateCartQuantity,
  onRemoveFromCart,
  onClearCart,
}: ProductDetailDrawerProps) {
  const [view, setView] = useState<"details" | "cart">("details");
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isUpdatingPrimary, setIsUpdatingPrimary] = useState(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  useEffect(() => {
    setActiveImageIndex(0);
  }, [product?.id]);

  const allImages: string[] = useMemo(() => {
    if (!product) return [];
    if (Array.isArray(product.images) && product.images.length > 0) {
      return product.images.filter(Boolean);
    }
    if ((product as any).image) {
      return [(product as any).image];
    }
    return [];
  }, [product]);

  const currentImageIndex = Math.min(Math.max(0, activeImageIndex), Math.max(0, allImages.length - 1));

  const handleSetCurrentAsPrimary = async () => {
    if (!product || currentImageIndex <= 0 || currentImageIndex >= allImages.length) return;
    const selectedImg = allImages[currentImageIndex];
    const reordered = [selectedImg, ...allImages.filter((_, i) => i !== currentImageIndex)];

    try {
      setIsUpdatingPrimary(true);
      const updatedProduct: CatalogProduct = {
        ...product,
        images: reordered,
      };

      if (product.id && !product.id.startsWith("fallback_")) {
        await apiService.updateProduct(product.id, { images: reordered });
      }

      if (onProductUpdated) onProductUpdated(updatedProduct);
      setActiveImageIndex(0);
      toast.success("Foto definida como principal do WhatsApp!");
    } catch (err: any) {
      toast.error("Erro ao atualizar foto principal: " + (err?.message || ""));
    } finally {
      setIsUpdatingPrimary(false);
    }
  };

  const handleSendActiveProduct = () => {
    if (!product) return;
    // Prioriza a foto atualmente visualizada para ser enviada na mensagem do chat
    const productToSend: CatalogProduct = currentImageIndex > 0 && allImages.length > 1
      ? {
          ...product,
          images: [allImages[currentImageIndex], ...allImages.filter((_, i) => i !== currentImageIndex)],
        }
      : product;

    onSendProductToChat(productToSend);
    toast.success(`"${product.name}" enviado no chat!`);
  };

  if (!isOpen) return null;

  const totalCartCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);
  const totalCartValue = cartItems.reduce((acc, item) => {
    const p = typeof item.product.price === "number" ? item.product.price : parseFloat(String(item.product.price)) || 0;
    return acc + p * item.quantity;
  }, 0);

  const formattedCartTotal = totalCartValue.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });

  const priceNum = product
    ? typeof product.price === "number"
      ? product.price
      : parseFloat(String(product.price)) || 0
    : 0;

  const isTelha = product?.id === "prod_telhas_ceramica" || product?.name.toUpperCase().includes("TELHAS");
  const formattedProductPrice = priceNum > 0 && !isTelha
    ? priceNum.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "";

  const handleCopyLink = () => {
    const url = product?.whatsapp_url || "https://wa.me/c/553193672075";
    navigator.clipboard?.writeText(url);
    toast.success("Link do produto copiado!", {
      description: url,
    });
  };

  const handleFinalizeCart = () => {
    if (cartItems.length === 0) return;
    onSendCartOrderToChat(cartItems, totalCartValue);
    onClearCart();
    onClose();
  };

  return (
    <div
      className="fixed inset-y-0 right-0 z-50 w-full sm:w-[440px] max-w-full bg-[#111b21] border-l border-[#2a3942] text-[#e9edef] shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
      data-testid="product-detail-drawer"
    >
      {/* Top Header matching WhatsApp Web */}
      <div className="h-16 px-4 bg-[#202c33] border-b border-[#2a3942] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (view === "cart") {
                setView("details");
              } else {
                onClose();
              }
            }}
            className="h-9 w-9 rounded-full flex items-center justify-center text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors"
            title="Voltar"
            aria-label="Voltar"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className="font-semibold text-base text-[#e9edef] truncate">
            {view === "cart" ? "Carrinho de Compras" : "Detalhes do Produto"}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {view === "details" && onEditProduct && product && (
            <button
              type="button"
              onClick={() => onEditProduct(product)}
              className="h-9 w-9 rounded-full flex items-center justify-center text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors"
              title="Editar item"
              aria-label="Editar item"
            >
              <PencilSimple className="h-5 w-5" />
            </button>
          )}

          {view === "details" && (
            <button
              type="button"
              onClick={handleCopyLink}
              className="h-9 w-9 rounded-full flex items-center justify-center text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors"
              title="Copiar link do produto"
              aria-label="Copiar link"
            >
              <ShareNetwork className="h-5 w-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setView((prev) => (prev === "cart" ? "details" : "cart"))}
            className="relative h-9 w-9 rounded-full flex items-center justify-center text-[#8696a0] hover:text-emerald-400 hover:bg-[#2a3942] transition-colors"
            title="Ver carrinho"
            aria-label="Ver carrinho"
          >
            <ShoppingCart className="h-5 w-5" />
            {totalCartCount > 0 && (
              <span className="absolute -top-1 -right-1 h-5 min-w-5 px-1 rounded-full bg-emerald-500 text-[#111b21] text-[11px] font-bold flex items-center justify-center">
                {totalCartCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-full flex items-center justify-center text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors ml-1"
            title="Fechar"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Content Area */}
      {view === "details" && product ? (
        <ScrollArea className="flex-1 p-4 space-y-4">
          {/* Main Product Image & Multi-Image Gallery */}
          <div className="space-y-2.5">
            <div
              className="w-full aspect-square max-h-[380px] rounded-2xl overflow-hidden bg-[#202c33] border border-[#2a3942] flex items-center justify-center relative shadow-lg group cursor-pointer"
              onClick={() => setIsLightboxOpen(true)}
              title="Clique para ampliar a foto em alta resolução"
            >
              {allImages.length > 0 ? (
                <>
                  <img
                    src={getCatalogImageUrl(allImages[currentImageIndex])}
                    alt={`${product.name} ${currentImageIndex + 1}`}
                    className="w-full h-full object-cover transition-all duration-300 group-hover:scale-102"
                    onError={(e) => {
                      (e.currentTarget as HTMLElement).style.display = "none";
                    }}
                  />

                  {/* Eye preview button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsLightboxOpen(true);
                    }}
                    className="absolute top-2.5 right-2.5 h-8 w-8 rounded-full bg-black/60 hover:bg-emerald-600 text-white flex items-center justify-center transition-colors shadow-lg z-10"
                    title="Visualizar em tela cheia (Preview Olho)"
                    aria-label="Visualizar imagem"
                  >
                    <Eye className="h-4 w-4" />
                  </button>

                  {/* Primary Photo Badge or Quick Swap Button */}
                  {currentImageIndex === 0 ? (
                    <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-emerald-500 text-[#111b21] text-[11px] font-bold shadow-lg flex items-center gap-1 z-10">
                      <Star className="h-3.5 w-3.5" weight="fill" />
                      <span>Capa WhatsApp</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSetCurrentAsPrimary();
                      }}
                      disabled={isUpdatingPrimary}
                      className="absolute top-2.5 left-2.5 px-3 py-1 rounded-full bg-[#111b21]/90 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/50 text-[11px] font-bold shadow-xl flex items-center gap-1.5 transition-all z-10"
                      title="Definir esta foto como capa principal para envio no WhatsApp"
                    >
                      {isUpdatingPrimary ? (
                        <Spinner className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Star className="h-3.5 w-3.5" weight="fill" />
                      )}
                      <span>{isUpdatingPrimary ? "Salvando..." : "Definir como Principal"}</span>
                    </button>
                  )}

                  {allImages.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveImageIndex((prev) => (prev > 0 ? prev - 1 : allImages.length - 1));
                        }}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors shadow-lg z-10"
                        title="Imagem anterior"
                        aria-label="Imagem anterior"
                      >
                        <CaretLeft className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveImageIndex((prev) => (prev < allImages.length - 1 ? prev + 1 : 0));
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors shadow-lg z-10"
                        title="Próxima imagem"
                        aria-label="Próxima imagem"
                      >
                        <CaretRight className="h-5 w-5" />
                      </button>
                      <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-xs text-[11px] font-semibold text-white/90">
                        {currentImageIndex + 1} / {allImages.length}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <div className="text-center text-muted-foreground p-8">
                  <Storefront className="h-16 w-16 mx-auto opacity-30 text-emerald-400" />
                  <p className="text-xs mt-2">Sem foto disponível</p>
                </div>
              )}
            </div>

            {/* Thumbnail Gallery Strip */}
            {allImages.length > 1 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 overflow-x-auto py-1 px-0.5">
                  {allImages.map((imgUrl, idx) => (
                    <button
                      key={`${imgUrl}-${idx}`}
                      type="button"
                      onClick={() => setActiveImageIndex(idx)}
                      className={cn(
                        "w-16 h-16 rounded-xl overflow-hidden border-2 shrink-0 transition-all bg-[#202c33] relative group",
                        idx === currentImageIndex
                          ? "border-emerald-500 ring-2 ring-emerald-500/30 scale-105"
                          : "border-[#2a3942] opacity-70 hover:opacity-100"
                      )}
                    >
                      <img
                        src={getCatalogImageUrl(imgUrl)}
                        alt={`Miniatura ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      {idx === 0 && (
                        <div className="absolute bottom-0 inset-x-0 bg-emerald-600 text-[8px] font-bold text-white text-center py-0.5">
                          CAPA
                        </div>
                      )}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between text-[11px] px-1 text-[#8696a0]">
                  <span>{allImages.length} fotos disponíveis</span>
                  {onEditProduct && (
                    <button
                      type="button"
                      onClick={() => onEditProduct(product)}
                      className="text-emerald-400 hover:text-emerald-300 font-semibold flex items-center gap-1 transition-colors"
                    >
                      <PencilSimple className="h-3.5 w-3.5" />
                      <span>Gerenciar fotos</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Product Meta Header */}
          <div className="mt-4 p-4 rounded-2xl bg-[#202c33]/60 border border-[#2a3942]/60 space-y-2">
            <h2 className="text-lg font-bold text-[#e9edef] leading-tight">
              {product.name}
            </h2>

            {formattedProductPrice && (
              <div className="text-xl font-extrabold text-emerald-400">
                {formattedProductPrice}
              </div>
            )}

            {product.code && (
              <div className="inline-block text-[11px] font-mono text-[#8696a0] bg-[#111b21] px-2 py-0.5 rounded border border-[#2a3942]">
                Código: {product.code}
              </div>
            )}
          </div>

          {/* Details & Description */}
          {product.description && (
            <div className="p-4 rounded-2xl bg-[#202c33]/40 border border-[#2a3942]/40 space-y-1.5">
              <h3 className="text-xs font-semibold text-[#8696a0] uppercase tracking-wider">
                Descrição do Produto
              </h3>
              <p className="text-sm text-[#e9edef] leading-relaxed whitespace-pre-wrap">
                {product.description}
              </p>
            </div>
          )}

          {/* Logistics & Delivery */}
          {(product.shipping || product.promotions) && (
            <div className="p-4 rounded-2xl bg-[#202c33]/40 border border-[#2a3942]/40 space-y-2 text-xs">
              {product.shipping && (
                <div className="flex items-center gap-2 text-[#8696a0]">
                  <Truck className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span className="text-[#e9edef]">{product.shipping}</span>
                </div>
              )}
              {product.promotions && (
                <div className="text-emerald-400 font-medium">
                  {product.promotions}
                </div>
              )}
            </div>
          )}

          <div className="h-20" />
        </ScrollArea>
      ) : view === "cart" ? (
        <div className="flex-1 flex flex-col overflow-hidden">
          <ScrollArea className="flex-1 p-4 space-y-3">
            {cartItems.length === 0 ? (
              <div className="py-20 text-center text-[#8696a0] space-y-3">
                <ShoppingCart className="h-12 w-12 mx-auto opacity-30 text-emerald-400" />
                <p className="text-sm font-medium">Seu carrinho está vazio</p>
                <p className="text-xs text-[#8696a0]">
                  Adicione produtos para criar pedidos rápidos.
                </p>
                {product && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setView("details")}
                    className="mt-2 text-xs border-emerald-500/40 text-emerald-400"
                  >
                    Voltar aos detalhes
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {cartItems.map(({ product: itemProd, quantity }) => {
                  const pNum = typeof itemProd.price === "number" ? itemProd.price : parseFloat(String(itemProd.price)) || 0;
                  const itemSubtotal = (pNum * quantity).toLocaleString("pt-BR", {
                    style: "currency",
                    currency: "BRL",
                  });

                  return (
                    <div
                      key={itemProd.id}
                      className="p-3 rounded-2xl bg-[#202c33] border border-[#2a3942] flex items-center justify-between gap-3 shadow-xs"
                    >
                      <div className="w-12 h-12 rounded-xl bg-[#111b21] border border-[#2a3942] shrink-0 overflow-hidden flex items-center justify-center">
                        {itemProd.images && itemProd.images[0] ? (
                          <img
                            src={getCatalogImageUrl(itemProd.images[0])}
                            alt={itemProd.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Storefront className="h-5 w-5 text-muted-foreground opacity-50" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs font-semibold text-[#e9edef] truncate">
                          {itemProd.name}
                        </h4>
                        <div className="text-xs text-emerald-400 font-bold mt-0.5">
                          {itemSubtotal}
                        </div>
                      </div>

                      {/* Stepper Quantity */}
                      <div className="flex items-center gap-1.5 shrink-0 bg-[#111b21] p-1 rounded-xl border border-[#2a3942]">
                        <button
                          type="button"
                          onClick={() => onUpdateCartQuantity(itemProd.id, -1)}
                          className="h-6 w-6 rounded-lg flex items-center justify-center text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33]"
                          title="Diminuir"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold text-[#e9edef]">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateCartQuantity(itemProd.id, 1)}
                          className="h-6 w-6 rounded-lg flex items-center justify-center text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33]"
                          title="Aumentar"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => onRemoveFromCart(itemProd.id)}
                        className="h-8 w-8 rounded-lg flex items-center justify-center text-[#8696a0] hover:text-red-400 hover:bg-red-500/10 transition-colors"
                        title="Remover produto"
                      >
                        <Trash className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>

          {/* Cart Footer with Total and Order CTA */}
          {cartItems.length > 0 && (
            <div className="p-4 bg-[#202c33] border-t border-[#2a3942] space-y-3 shrink-0">
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#8696a0] font-medium">Total do Pedido:</span>
                <span className="text-lg font-extrabold text-emerald-400">
                  {formattedCartTotal}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onClearCart}
                  className="h-10 text-xs border-[#2a3942] text-[#8696a0] hover:text-red-400 hover:bg-red-500/10"
                >
                  Limpar
                </Button>

                <Button
                  type="button"
                  onClick={handleFinalizeCart}
                  className="flex-1 h-10 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs rounded-xl shadow-md flex items-center justify-center gap-2 transition-all hover:scale-[1.01] active:scale-[0.99]"
                >
                  <PaperPlaneTilt className="h-4 w-4" weight="fill" />
                  <span>Enviar Pedido no Chat ({totalCartCount})</span>
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Sticky Bottom Actions in Details View */}
      {view === "details" && product && (
        <div className="p-4 bg-[#202c33] border-t border-[#2a3942] flex items-center gap-2.5 shrink-0">
          {onEditProduct && (
            <Button
              type="button"
              variant="outline"
              onClick={() => onEditProduct(product)}
              className="h-11 px-3 border-[#2a3942] text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33] rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5"
              title="Editar detalhes do produto"
            >
              <PencilSimple className="h-4 w-4" />
              <span>Editar</span>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onAddToCart(product);
              toast.success(`"${product.name}" adicionado ao carrinho!`, {
                action: {
                  label: "Ver carrinho",
                  onClick: () => setView("cart"),
                },
              });
            }}
            className="flex-1 h-11 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 rounded-xl font-semibold text-xs flex items-center justify-center gap-2"
          >
            <ShoppingCart className="h-4 w-4" />
            <span>Adicionar ao carrinho</span>
          </Button>

          <Button
            type="button"
            onClick={handleSendActiveProduct}
            className="flex-1 h-11 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-semibold text-xs flex items-center justify-center gap-2 shadow-md transition-all hover:scale-[1.01] active:scale-[0.99]"
          >
            <PaperPlaneTilt className="h-4 w-4" weight="fill" />
            <span>Enviar no Chat</span>
          </Button>
        </div>
      )}

      {/* Lightbox em Alta Resolução (Preview do Olho / Estilo WhatsApp Web) */}
      {isLightboxOpen && allImages.length > 0 && (
        <div
          className="fixed inset-0 z-[110] bg-black/95 flex flex-col justify-between p-4 animate-in fade-in duration-200"
          onClick={() => setIsLightboxOpen(false)}
          data-testid="lightbox-preview"
        >
          {/* Top Bar */}
          <div
            className="flex items-center justify-between text-white/90 px-4 py-2 bg-black/60 backdrop-blur rounded-2xl border border-white/10 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 min-w-0">
              <Eye className="w-5 h-5 text-emerald-400 shrink-0" weight="bold" />
              <div className="truncate">
                <span className="font-semibold text-sm text-white">{product?.name}</span>
                <span className="ml-2 text-xs text-white/60">
                  (Foto {currentImageIndex + 1} de {allImages.length}) • Qualidade Original WhatsApp Web
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsLightboxOpen(false)}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
              title="Fechar (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Main Large Image */}
          <div
            className="relative flex-1 flex items-center justify-center p-4 min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {allImages.length > 1 && (
              <button
                type="button"
                onClick={() => setActiveImageIndex((prev) => (prev > 0 ? prev - 1 : allImages.length - 1))}
                className="absolute left-6 z-10 p-3 rounded-full bg-black/70 hover:bg-emerald-600 border border-white/20 text-white shadow-xl transition-all hover:scale-110 active:scale-95"
                title="Foto anterior"
              >
                <CaretLeft className="w-6 h-6" weight="bold" />
              </button>
            )}

            <img
              src={getCatalogImageUrl(allImages[currentImageIndex])}
              alt={`${product?.name} em alta resolução`}
              className="max-h-full max-w-full object-contain rounded-xl shadow-2xl transition-all"
            />

            {allImages.length > 1 && (
              <button
                type="button"
                onClick={() => setActiveImageIndex((prev) => (prev < allImages.length - 1 ? prev + 1 : 0))}
                className="absolute right-6 z-10 p-3 rounded-full bg-black/70 hover:bg-emerald-600 border border-white/20 text-white shadow-xl transition-all hover:scale-110 active:scale-95"
                title="Próxima foto"
              >
                <CaretRight className="w-6 h-6" weight="bold" />
              </button>
            )}
          </div>

          {/* Bottom Thumbnails */}
          {allImages.length > 1 && (
            <div
              className="flex items-center justify-center gap-2 py-2 overflow-x-auto shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              {allImages.map((img, idx) => (
                <button
                  key={img}
                  type="button"
                  onClick={() => setActiveImageIndex(idx)}
                  className={cn(
                    "relative h-14 w-14 rounded-lg overflow-hidden border-2 transition-all shrink-0",
                    idx === currentImageIndex
                      ? "border-emerald-500 scale-105 shadow-md shadow-emerald-500/20"
                      : "border-white/20 opacity-60 hover:opacity-100"
                  )}
                >
                  <img
                    src={getCatalogImageUrl(img)}
                    alt={`Miniatura ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

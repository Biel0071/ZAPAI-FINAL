import React, { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  UploadSimple,
  Trash,
  ShoppingBag,
  Spinner,
  Image as ImageIcon,
  Check,
  Tag,
  CurrencyCircleDollar,
  Star,
  Plus,
  X,
  ArrowLeft,
  ArrowRight,
  LinkSimple,
  Eye,
  CaretLeft,
  CaretRight,
} from "@phosphor-icons/react";
import { apiService } from "@/core/services/apiService";
import { toast } from "sonner";
import { cn } from "@/core/lib/utils";
import { getCatalogImageUrl } from "@/pages/Inbox/components/CatalogSelectorPopover";

export interface EditableProduct {
  id?: string;
  name: string;
  code?: string;
  price: number | string;
  description?: string;
  category?: string;
  stock?: number | string;
  images?: string[];
  image?: string;
  condition?: string;
  shipping?: string;
  whatsapp_url?: string;
}

interface ProductFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  product?: EditableProduct | null;
  onSaved?: (savedProduct: any) => void;
  onDeleted?: (deletedId: string) => void;
}

const COMMON_CATEGORIES = [
  "Caixas d'Água",
  "Cimento & Argamassa",
  "Agregados & Areia",
  "Tijolos & Blocos",
  "Churrasqueiras & Lazer",
  "Coberturas & Telhas",
  "Tintas & Acabamento",
  "Geral",
];

export function ProductFormModal({
  isOpen,
  onClose,
  product,
  onSaved,
  onDeleted,
}: ProductFormModalProps) {
  const isEditing = Boolean(product?.id);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [price, setPrice] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Geral");
  const [stock, setStock] = useState("10");
  const [images, setImages] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [customUrl, setCustomUrl] = useState("");
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  useEffect(() => {
    if (product) {
      setName(product.name || "");
      setCode(product.code || "");
      setPrice(String(product.price ?? ""));
      setDescription(product.description || "");
      setCategory(product.category || "Geral");
      setStock(String(product.stock ?? "10"));
      
      const rawImgs = Array.isArray(product.images) && product.images.length > 0
        ? product.images.filter(Boolean)
        : (product.image ? [product.image] : []);
      setImages(rawImgs);
    } else {
      setName("");
      setCode("");
      setPrice("");
      setDescription("");
      setCategory("Geral");
      setStock("10");
      setImages([]);
    }
    setShowUrlInput(false);
    setCustomUrl("");
  }, [product, isOpen]);

  const handleImageFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    try {
      setUploadingImage(true);
      const newUrls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const res = await apiService.uploadProductImage(file);
        if (res?.success && res.url) {
          newUrls.push(res.url);
        }
      }
      if (newUrls.length > 0) {
        setImages((prev) => [...prev, ...newUrls]);
        toast.success(
          newUrls.length === 1
            ? "Foto adicionada à galeria!"
            : `${newUrls.length} fotos adicionadas à galeria!`
        );
      }
    } catch (err: any) {
      toast.error("Erro ao enviar imagem: " + (err?.message || "Tente novamente"));
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleAddUrl = () => {
    const trimmed = customUrl.trim();
    if (!trimmed) return;
    if (!images.includes(trimmed)) {
      setImages((prev) => [...prev, trimmed]);
      toast.success("Foto adicionada via URL!");
    }
    setCustomUrl("");
    setShowUrlInput(false);
  };

  const handleSetPrimary = (index: number) => {
    if (index <= 0 || index >= images.length) return;
    setImages((prev) => {
      const target = prev[index];
      const rest = prev.filter((_, i) => i !== index);
      return [target, ...rest];
    });
    toast.success("Foto definida como principal (será exibida no envio do WhatsApp).");
  };

  const handleRemoveImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
    toast.info("Foto removida da galeria.");
  };

  const handleMoveImage = (from: number, to: number) => {
    if (to < 0 || to >= images.length) return;
    setImages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      return copy;
    });
  };

  const handleSave = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      toast.warning("Informe o nome do produto.");
      return;
    }

    const priceNum = parseFloat(price.replace(",", "."));
    if (isNaN(priceNum) || priceNum < 0) {
      toast.warning("Informe um preço válido.");
      return;
    }

    try {
      setSaving(true);
      const cleanImages = images.filter(Boolean);
      const finalImages = cleanImages.length > 0 ? cleanImages : ["/assets/catalog/areia_m3.png"];

      const payload = {
        name: cleanName,
        code: code.trim(),
        price: priceNum,
        description: description.trim(),
        category: category.trim() || "Geral",
        stock: parseInt(stock, 10) || 10,
        images: finalImages,
      };

      let result;
      if (isEditing && product?.id) {
        result = await apiService.updateProduct(product.id, payload);
        toast.success(`"${cleanName}" atualizado com sucesso!`);
      } else {
        result = await apiService.createProduct(payload);
        toast.success(`"${cleanName}" criado no catálogo com sucesso!`);
      }

      if (onSaved) onSaved(result?.data || payload);
      onClose();
    } catch (err: any) {
      toast.error("Erro ao salvar produto: " + (err?.message || ""));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!product?.id) return;
    if (!confirm(`Deseja realmente excluir o produto "${name}" do catálogo?`)) return;

    try {
      setDeleting(true);
      await apiService.deleteProduct(product.id);
      toast.success("Produto removido do catálogo.");
      if (onDeleted) onDeleted(product.id);
      onClose();
    } catch (err: any) {
      toast.error("Erro ao excluir produto: " + (err?.message || ""));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl bg-[#111b21] text-[#e9edef] border-[#2a3942] p-0 overflow-hidden shadow-2xl rounded-2xl">
        <DialogHeader className="px-5 py-4 bg-[#202c33] border-b border-[#2a3942]">
          <DialogTitle className="text-base font-bold text-[#e9edef] flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-emerald-400" weight="fill" />
            <span>{isEditing ? "Editar item do catálogo" : "Adicionar novo item"}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-[#8696a0]">
            {isEditing
              ? "Gerencie fotos, capa principal, preço e detalhes oficiais sincronizados com o WhatsApp Web."
              : "Cadastre um novo produto com galeria de fotos e preço real para envio instantâneo no chat."}
          </DialogDescription>
        </DialogHeader>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Galeria de Fotos do Catálogo */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-[#8696a0] uppercase tracking-wider flex items-center gap-1.5">
                <ImageIcon className="h-4 w-4 text-emerald-400" />
                <span>Fotos do Catálogo ({images.length})</span>
              </Label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowUrlInput(!showUrlInput)}
                  className="h-7 text-[11px] font-semibold border-[#2a3942] bg-[#202c33] text-[#8696a0] hover:text-[#e9edef] hover:bg-[#2a3942] gap-1 rounded-lg px-2"
                >
                  <LinkSimple className="h-3.5 w-3.5" />
                  <span>{showUrlInput ? "Cancelar URL" : "+ Via URL"}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingImage}
                  className="h-7 text-[11px] font-semibold border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 gap-1 rounded-lg px-2.5"
                >
                  {uploadingImage ? (
                    <Spinner className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <UploadSimple className="h-3.5 w-3.5" />
                  )}
                  <span>+ Carregar Fotos</span>
                </Button>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleImageFilesChange}
            />

            {/* Input para URL de imagem externa */}
            {showUrlInput && (
              <div className="p-3 rounded-xl bg-[#202c33] border border-[#2a3942] flex items-center gap-2 animate-in fade-in duration-150">
                <Input
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="https://exemplo.com/foto_produto.jpg"
                  className="h-8 text-xs bg-[#111b21] border-[#2a3942] text-[#e9edef] rounded-lg"
                  onKeyDown={(e) => e.key === "Enter" && handleAddUrl()}
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddUrl}
                  className="h-8 px-3 text-xs bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-semibold"
                >
                  Adicionar
                </Button>
              </div>
            )}

            {/* Grade de Fotos */}
            {images.length > 0 ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {images.map((imgUrl, index) => {
                    const isPrimary = index === 0;
                    return (
                      <div
                        key={`${imgUrl}-${index}`}
                        className={cn(
                          "relative group rounded-xl overflow-hidden border-2 bg-[#202c33] aspect-square flex flex-col justify-between transition-all",
                          isPrimary
                            ? "border-emerald-500 ring-2 ring-emerald-500/20 shadow-md"
                            : "border-[#2a3942] hover:border-[#8696a0]/50"
                        )}
                      >
                        <img
                          src={getCatalogImageUrl(imgUrl)}
                          alt={`Foto ${index + 1}`}
                          className="w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform duration-300"
                          onClick={() => setPreviewIndex(index)}
                          title="Clique para ampliar em tela cheia (Preview)"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = "/assets/catalog/areia_m3.png";
                          }}
                        />

                        {/* Top Badges / Actions */}
                        <div className="absolute top-1.5 inset-x-1.5 flex items-center justify-between pointer-events-none">
                          {isPrimary ? (
                            <span className="px-1.5 py-0.5 rounded-md bg-emerald-500 text-[#111b21] text-[10px] font-bold shadow-md flex items-center gap-1 pointer-events-auto">
                              <Star className="h-3 w-3" weight="fill" />
                              <span>Principal</span>
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded-md bg-black/60 backdrop-blur-xs text-white text-[10px] font-medium">
                              #{index + 1}
                            </span>
                          )}

                          <div className="flex items-center gap-1 pointer-events-auto">
                            {/* Preview Eye Button */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewIndex(index);
                              }}
                              className="h-6 w-6 rounded-md bg-black/75 hover:bg-emerald-600 text-white flex items-center justify-center transition-colors shadow-md opacity-90 group-hover:opacity-100"
                              title="Visualizar em tamanho real (Preview do Olho)"
                              aria-label="Visualizar foto"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveImage(index);
                              }}
                              className="h-6 w-6 rounded-md bg-black/75 hover:bg-red-600 text-white flex items-center justify-center transition-colors shadow-md opacity-0 group-hover:opacity-100"
                              title="Remover foto"
                              aria-label="Remover foto"
                            >
                              <Trash className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Bottom Overlay Actions */}
                        <div className="absolute bottom-1.5 inset-x-1.5 flex items-center justify-between gap-1 pointer-events-auto">
                          {!isPrimary ? (
                            <button
                              type="button"
                              onClick={() => handleSetPrimary(index)}
                              className="flex-1 py-1 px-1.5 rounded-lg bg-[#111b21]/90 hover:bg-emerald-600 text-emerald-400 hover:text-white text-[10px] font-bold transition-all shadow-md flex items-center justify-center gap-1 opacity-90 group-hover:opacity-100 border border-emerald-500/40"
                              title="Tornar esta a foto principal de capa"
                            >
                              <Star className="h-3 w-3" weight="fill" />
                              <span>Usar como Capa</span>
                            </button>
                          ) : (
                            <div className="text-[10px] text-emerald-300 font-medium bg-black/70 px-1.5 py-0.5 rounded-md w-full text-center">
                              Capa do WhatsApp
                            </div>
                          )}

                          {/* Reorder Arrows */}
                          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                            {index > 0 && (
                              <button
                                type="button"
                                onClick={() => handleMoveImage(index, index - 1)}
                                className="h-5 w-5 rounded bg-black/80 hover:bg-[#2a3942] text-white flex items-center justify-center text-[10px]"
                                title="Mover para esquerda"
                              >
                                <ArrowLeft className="h-3 w-3" />
                              </button>
                            )}
                            {index < images.length - 1 && (
                              <button
                                type="button"
                                onClick={() => handleMoveImage(index, index + 1)}
                                className="h-5 w-5 rounded bg-black/80 hover:bg-[#2a3942] text-white flex items-center justify-center text-[10px]"
                                title="Mover para direita"
                              >
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Add more slot */}
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-[#2a3942] hover:border-emerald-500/60 bg-[#202c33]/40 hover:bg-[#202c33] rounded-xl aspect-square flex flex-col items-center justify-center text-[#8696a0] hover:text-[#e9edef] cursor-pointer transition-all p-2 text-center group"
                  >
                    <Plus className="h-6 w-6 text-emerald-400 group-hover:scale-110 transition-transform mb-1" />
                    <span className="text-[11px] font-semibold leading-tight">Adicionar</span>
                    <span className="text-[9px] text-[#8696a0]">fotos</span>
                  </div>
                </div>

                <p className="text-[11px] text-[#8696a0] leading-relaxed">
                  💡 <strong className="text-emerald-400">Dica:</strong> A foto marcada como <span className="text-emerald-400 font-bold">Principal</span> é a capa oficial enviada ao cliente no WhatsApp. Você pode alternar clicando em &quot;Usar como Capa&quot;.
                </p>
              </div>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="p-6 border-2 border-dashed border-[#2a3942] hover:border-emerald-500/60 bg-[#202c33]/40 rounded-2xl flex flex-col items-center justify-center text-center cursor-pointer transition-colors group"
              >
                <ImageIcon className="h-10 w-10 text-emerald-400/70 group-hover:scale-110 transition-transform mb-2" />
                <p className="text-xs font-semibold text-[#e9edef]">Nenhuma foto adicionada ainda</p>
                <p className="text-[11px] text-[#8696a0] mt-0.5">
                  Clique aqui para carregar fotos do produto (PNG, JPG, WebP)
                </p>
              </div>
            )}
          </div>

          {/* Nome do Produto */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-[#8696a0] uppercase tracking-wider">
              Nome do produto *
            </Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: CAIXA - 5000L ou AREIA - M³"
              className="bg-[#202c33] border-[#2a3942] text-[#e9edef] rounded-xl h-10 text-sm focus:border-emerald-500"
            />
          </div>

          {/* Preço e Código SKU */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[#8696a0] uppercase tracking-wider">
                Preço (R$) *
              </Label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs text-[#8696a0] font-bold">R$</span>
                <Input
                  type="number"
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="0,00"
                  className="pl-9 bg-[#202c33] border-[#2a3942] text-[#e9edef] rounded-xl h-10 text-sm font-semibold focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[#8696a0] uppercase tracking-wider">
                Código / SKU
              </Label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Ex: CX-5000"
                className="bg-[#202c33] border-[#2a3942] text-[#e9edef] rounded-xl h-10 text-sm focus:border-emerald-500 font-mono"
              />
            </div>
          </div>

          {/* Categoria / Coleção */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-[#8696a0] uppercase tracking-wider">
              Coleção / Categoria
            </Label>
            <div className="flex gap-1.5 flex-wrap mb-1.5">
              {COMMON_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={cn(
                    "text-[10px] px-2 py-0.5 rounded-full border transition-colors",
                    category === cat
                      ? "border-emerald-500 bg-emerald-500/20 text-emerald-300 font-semibold"
                      : "border-[#2a3942] bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]"
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>
            <Input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Digite ou escolha uma categoria"
              className="bg-[#202c33] border-[#2a3942] text-[#e9edef] rounded-xl h-9 text-xs focus:border-emerald-500"
            />
          </div>

          {/* Descrição */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-[#8696a0] uppercase tracking-wider">
              Descrição do produto
            </Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descreva detalhes, especificações, dimensões ou condições de entrega..."
              rows={3}
              className="bg-[#202c33] border-[#2a3942] text-[#e9edef] rounded-xl text-xs focus:border-emerald-500 resize-none"
            />
          </div>
        </div>

        <DialogFooter className="px-5 py-3.5 bg-[#202c33] border-t border-[#2a3942] flex items-center justify-between sm:justify-between">
          {isEditing ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleDelete}
              disabled={deleting || saving}
              className="text-destructive hover:text-destructive hover:bg-destructive/10 text-xs gap-1 rounded-xl h-9"
            >
              {deleting ? <Spinner className="h-3.5 w-3.5 animate-spin" /> : <Trash className="h-3.5 w-3.5" />}
              <span>Excluir</span>
            </Button>
          ) : <div />}

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="text-[#8696a0] hover:text-[#e9edef] text-xs rounded-xl h-9"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleSave}
              disabled={saving || uploadingImage}
              className="bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-xs px-4 rounded-xl h-9 gap-1.5 shadow-md"
            >
              {saving ? <Spinner className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" weight="bold" />}
              <span>{isEditing ? "Salvar alterações" : "Adicionar item"}</span>
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>

      {/* Lightbox High-Resolution Eye Preview Modal (Preview Olho) */}
      {previewIndex !== null && images[previewIndex] && (
        <div
          className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-md flex flex-col items-center justify-between p-4 sm:p-6 animate-in fade-in duration-200 select-none"
          onClick={() => setPreviewIndex(null)}
        >
          {/* Top Bar */}
          <div
            className="w-full max-w-4xl flex items-center justify-between text-white pb-3 border-b border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-bold text-sm text-white truncate">{name || "Foto do Catálogo"}</span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-emerald-400 text-xs font-bold">
                {previewIndex + 1} / {images.length}
              </span>
              {previewIndex === 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500 text-[#111b21] text-xs font-bold flex items-center gap-1">
                  <Star className="h-3 w-3" weight="fill" />
                  Capa Oficial WhatsApp
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {previewIndex !== 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    handleSetPrimary(previewIndex);
                    setPreviewIndex(0);
                  }}
                  className="h-8 gap-1.5 text-xs font-bold bg-[#202c33] border-emerald-500/50 text-emerald-400 hover:bg-emerald-600 hover:text-white"
                >
                  <Star className="h-3.5 w-3.5" weight="fill" />
                  Usar como Capa
                </Button>
              )}
              <button
                type="button"
                onClick={() => setPreviewIndex(null)}
                className="h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                title="Fechar (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Main Large Image with Previous / Next Arrows */}
          <div
            className="relative flex-1 w-full max-w-5xl flex items-center justify-center my-3"
            onClick={(e) => e.stopPropagation()}
          >
            {images.length > 1 && (
              <button
                type="button"
                onClick={() => setPreviewIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : images.length - 1))}
                className="absolute left-2 sm:left-4 z-10 h-11 w-11 rounded-full bg-black/60 hover:bg-black/90 text-white flex items-center justify-center shadow-2xl transition-transform hover:scale-110 border border-white/20"
                title="Foto anterior"
              >
                <CaretLeft className="h-6 w-6" />
              </button>
            )}

            <img
              src={getCatalogImageUrl(images[previewIndex])}
              alt={`${name} ${previewIndex + 1}`}
              className="max-h-[72vh] max-w-[85vw] object-contain rounded-2xl shadow-2xl border border-white/10 transition-all duration-300 select-none"
            />

            {images.length > 1 && (
              <button
                type="button"
                onClick={() => setPreviewIndex((prev) => (prev !== null && prev < images.length - 1 ? prev + 1 : 0))}
                className="absolute right-2 sm:right-4 z-10 h-11 w-11 rounded-full bg-black/60 hover:bg-black/90 text-white flex items-center justify-center shadow-2xl transition-transform hover:scale-110 border border-white/20"
                title="Próxima foto"
              >
                <CaretRight className="h-6 w-6" />
              </button>
            )}
          </div>

          {/* Bottom Thumbnails Strip */}
          <div
            className="w-full max-w-4xl flex items-center justify-center gap-2 overflow-x-auto py-2"
            onClick={(e) => e.stopPropagation()}
          >
            {images.map((img, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setPreviewIndex(idx)}
                className={`relative h-14 w-14 rounded-lg overflow-hidden border-2 transition-all shrink-0 ${
                  previewIndex === idx
                    ? "border-emerald-500 scale-105 shadow-lg"
                    : "border-transparent opacity-60 hover:opacity-100"
                }`}
              >
                <img src={getCatalogImageUrl(img)} alt={`Thumb ${idx + 1}`} className="w-full h-full object-cover" />
                {idx === 0 && (
                  <span className="absolute bottom-0 inset-x-0 bg-emerald-500 text-[9px] text-black font-black text-center">
                    CAPA
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </Dialog>
  );
}

